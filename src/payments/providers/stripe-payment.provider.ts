import { IncomingHttpHeaders } from 'node:http';
import * as Stripe from 'stripe';
import {
  CreateProviderPaymentInput,
  InvalidWebhookError,
  PaymentProvider,
  ProviderEvent,
  ProviderPayment,
  ProviderRefund,
} from './payment-provider';

type StripeClient = InstanceType<typeof Stripe>;
type StripeEvent = ReturnType<StripeClient['webhooks']['constructEvent']>;

/** Identifiant d'un objet Stripe référencé, développé ou non. */
function idOf(reference: string | { id: string } | null): string | null {
  if (!reference) return null;
  return typeof reference === 'string' ? reference : reference.id;
}

/**
 * Paiement en ligne via Stripe (PaymentIntents).
 *
 * Le front affiche Stripe Elements (web) ou PaymentSheet (mobile) avec le `clientSecret` :
 * la carte est saisie chez Stripe, 3-D Secure compris. Le résultat est notifié par webhook
 * signé (`STRIPE_WEBHOOK_SECRET`) : la confirmation côté navigateur n'est jamais crue.
 */
export class StripePaymentProvider implements PaymentProvider {
  readonly name = 'stripe';
  private readonly stripe: StripeClient;

  constructor(
    secretKey: string,
    private readonly webhookSecret: string,
    client?: StripeClient,
  ) {
    this.stripe = client ?? new Stripe(secretKey, { maxNetworkRetries: 2 });
  }

  async createPayment(
    input: CreateProviderPaymentInput,
  ): Promise<ProviderPayment> {
    const intent = await this.stripe.paymentIntents.create(
      {
        amount: input.amountCents,
        currency: input.currency.toLowerCase(),
        automatic_payment_methods: { enabled: true },
        description: `GoodFood — commande ${input.orderNumber}`,
        metadata: {
          paymentId: input.paymentId,
          orderId: input.orderId,
          orderNumber: input.orderNumber,
        },
      },
      // Un nouvel appel avec le même paiement ne crée pas un second PaymentIntent
      { idempotencyKey: `payment-${input.paymentId}` },
    );
    return { providerPaymentId: intent.id, clientSecret: intent.client_secret };
  }

  async getClientSecret(providerPaymentId: string): Promise<string | null> {
    const intent = await this.stripe.paymentIntents.retrieve(providerPaymentId);
    return intent.client_secret;
  }

  async refund(input: {
    providerPaymentId: string;
    amountCents: number;
    idempotencyKey: string;
  }): Promise<ProviderRefund> {
    const refund = await this.stripe.refunds.create(
      { payment_intent: input.providerPaymentId, amount: input.amountCents },
      { idempotencyKey: input.idempotencyKey },
    );
    return { refundId: refund.id, succeeded: refund.status === 'succeeded' };
  }

  parseWebhook(rawBody: Buffer, headers: IncomingHttpHeaders): ProviderEvent {
    const signature = headers['stripe-signature'];
    if (typeof signature !== 'string') {
      throw new InvalidWebhookError('En-tête Stripe-Signature absent');
    }

    let event: StripeEvent;
    try {
      event = this.stripe.webhooks.constructEvent(
        rawBody,
        signature,
        this.webhookSecret,
      );
    } catch (error) {
      throw new InvalidWebhookError((error as Error).message);
    }

    switch (event.type) {
      case 'payment_intent.succeeded':
        return {
          kind: 'payment_succeeded',
          eventId: event.id,
          providerPaymentId: event.data.object.id,
        };
      case 'payment_intent.payment_failed':
      case 'payment_intent.canceled': {
        const intent = event.data.object;
        return {
          kind: 'payment_failed',
          eventId: event.id,
          providerPaymentId: intent.id,
          reason:
            intent.last_payment_error?.message ??
            intent.last_payment_error?.code ??
            intent.cancellation_reason ??
            null,
        };
      }
      case 'charge.refunded': {
        const charge = event.data.object;
        const providerPaymentId = idOf(charge.payment_intent);
        // Remboursement total uniquement (les remboursements partiels ne sont pas gérés)
        return charge.refunded && providerPaymentId
          ? { kind: 'refund_succeeded', eventId: event.id, providerPaymentId }
          : { kind: 'ignored', eventId: event.id, type: event.type };
      }
      case 'refund.created':
      case 'refund.updated': {
        const refund = event.data.object;
        const providerPaymentId = idOf(refund.payment_intent);
        return refund.status === 'succeeded' && providerPaymentId
          ? { kind: 'refund_succeeded', eventId: event.id, providerPaymentId }
          : { kind: 'ignored', eventId: event.id, type: event.type };
      }
      default:
        return { kind: 'ignored', eventId: event.id, type: event.type };
    }
  }
}
