import { createHmac, timingSafeEqual } from 'node:crypto';
import { IncomingHttpHeaders } from 'node:http';
import { uuidv7 } from '../../common/uuid-v7';
import {
  CreateProviderPaymentInput,
  InvalidWebhookError,
  PaymentProvider,
  ProviderEvent,
  ProviderPayment,
  ProviderRefund,
} from './payment-provider';

export const FAKE_SIGNATURE_HEADER = 'x-fake-signature';

export type FakeWebhookType =
  'payment.succeeded' | 'payment.failed' | 'refund.succeeded';

export interface FakeWebhookBody {
  id: string;
  type: FakeWebhookType;
  providerPaymentId: string;
  reason?: string;
}

export function signFakeWebhook(body: string, secret: string): string {
  return createHmac('sha256', secret).update(body).digest('hex');
}

/**
 * Prestataire simulé, pour le développement et les tests sans compte Stripe.
 * Le paiement est « réalisé » en envoyant un webhook signé (`npm run payment:simulate`).
 * Refusé en production.
 */
export class FakePaymentProvider implements PaymentProvider {
  readonly name = 'fake';

  constructor(private readonly webhookSecret: string) {}

  createPayment(input: CreateProviderPaymentInput): Promise<ProviderPayment> {
    const providerPaymentId = `fake_pi_${input.paymentId}`;
    return Promise.resolve({
      providerPaymentId,
      clientSecret: `${providerPaymentId}_secret_${uuidv7()}`,
    });
  }

  getClientSecret(providerPaymentId: string): Promise<string | null> {
    return Promise.resolve(`${providerPaymentId}_secret_${uuidv7()}`);
  }

  refund(): Promise<ProviderRefund> {
    return Promise.resolve({
      refundId: `fake_re_${uuidv7()}`,
      succeeded: true,
    });
  }

  parseWebhook(rawBody: Buffer, headers: IncomingHttpHeaders): ProviderEvent {
    const signature = headers[FAKE_SIGNATURE_HEADER];
    const expected = signFakeWebhook(
      rawBody.toString('utf8'),
      this.webhookSecret,
    );
    if (
      typeof signature !== 'string' ||
      signature.length !== expected.length ||
      !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))
    ) {
      throw new InvalidWebhookError('Signature invalide');
    }

    let body: FakeWebhookBody;
    try {
      body = JSON.parse(rawBody.toString('utf8')) as FakeWebhookBody;
    } catch {
      throw new InvalidWebhookError('Corps JSON invalide');
    }

    switch (body.type) {
      case 'payment.succeeded':
        return {
          kind: 'payment_succeeded',
          eventId: body.id,
          providerPaymentId: body.providerPaymentId,
        };
      case 'payment.failed':
        return {
          kind: 'payment_failed',
          eventId: body.id,
          providerPaymentId: body.providerPaymentId,
          reason: body.reason ?? 'Carte refusée',
        };
      case 'refund.succeeded':
        return {
          kind: 'refund_succeeded',
          eventId: body.id,
          providerPaymentId: body.providerPaymentId,
        };
      default:
        return { kind: 'ignored', eventId: body.id, type: String(body.type) };
    }
  }
}
