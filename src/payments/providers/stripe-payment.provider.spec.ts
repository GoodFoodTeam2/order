import * as Stripe from 'stripe';
import { InvalidWebhookError } from './payment-provider';
import { StripePaymentProvider } from './stripe-payment.provider';

const WEBHOOK_SECRET = 'whsec_test_secret';

/**
 * Les webhooks sont signés avec l'outil de test de la librairie Stripe : la vérification
 * de signature testée est la vraie, sans appel réseau.
 */
describe('StripePaymentProvider', () => {
  const stripe = new Stripe('sk_test_dummy');
  const provider = new StripePaymentProvider(
    'sk_test_dummy',
    WEBHOOK_SECRET,
    stripe,
  );

  afterEach(() => jest.restoreAllMocks());

  function signedWebhook(event: object, secret = WEBHOOK_SECRET) {
    const payload = JSON.stringify(event);
    return {
      body: Buffer.from(payload),
      headers: {
        'stripe-signature': stripe.webhooks.generateTestHeaderString({
          payload,
          secret,
        }),
      },
    };
  }

  function event(type: string, object: object) {
    return {
      id: 'evt_1',
      object: 'event',
      type,
      data: { object },
    };
  }

  describe('création du paiement', () => {
    it('crée un PaymentIntent idempotent et renvoie le secret client', async () => {
      const create = jest
        .spyOn(stripe.paymentIntents, 'create')
        .mockResolvedValue({
          id: 'pi_123',
          client_secret: 'pi_123_secret_abc',
        } as never);

      await expect(
        provider.createPayment({
          paymentId: 'pay-1',
          orderId: 'order-1',
          orderNumber: 'GF-20261111-ABCDEF',
          amountCents: 3630,
          currency: 'EUR',
        }),
      ).resolves.toEqual({
        providerPaymentId: 'pi_123',
        clientSecret: 'pi_123_secret_abc',
      });

      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({
          amount: 3630,
          currency: 'eur',
          automatic_payment_methods: { enabled: true },
          metadata: {
            paymentId: 'pay-1',
            orderId: 'order-1',
            orderNumber: 'GF-20261111-ABCDEF',
          },
        }),
        { idempotencyKey: 'payment-pay-1' },
      );
    });

    it('rembourse intégralement le PaymentIntent', async () => {
      const create = jest
        .spyOn(stripe.refunds, 'create')
        .mockResolvedValue({ id: 're_1', status: 'pending' } as never);

      await expect(
        provider.refund({
          providerPaymentId: 'pi_123',
          amountCents: 3630,
          idempotencyKey: 'refund-pay-1',
        }),
      ).resolves.toEqual({ refundId: 're_1', succeeded: false });
      expect(create).toHaveBeenCalledWith(
        { payment_intent: 'pi_123', amount: 3630 },
        { idempotencyKey: 'refund-pay-1' },
      );
    });
  });

  describe('webhooks', () => {
    it('traduit un paiement réussi', () => {
      const { body, headers } = signedWebhook(
        event('payment_intent.succeeded', { id: 'pi_123' }),
      );

      expect(provider.parseWebhook(body, headers)).toEqual({
        kind: 'payment_succeeded',
        eventId: 'evt_1',
        providerPaymentId: 'pi_123',
      });
    });

    it('traduit un paiement refusé avec sa raison', () => {
      const { body, headers } = signedWebhook(
        event('payment_intent.payment_failed', {
          id: 'pi_123',
          last_payment_error: {
            code: 'card_declined',
            message: 'Your card was declined.',
          },
        }),
      );

      expect(provider.parseWebhook(body, headers)).toEqual({
        kind: 'payment_failed',
        eventId: 'evt_1',
        providerPaymentId: 'pi_123',
        reason: 'Your card was declined.',
      });
    });

    it('traduit un paiement annulé en refus', () => {
      const { body, headers } = signedWebhook(
        event('payment_intent.canceled', {
          id: 'pi_123',
          last_payment_error: null,
          cancellation_reason: 'abandoned',
        }),
      );

      expect(provider.parseWebhook(body, headers)).toMatchObject({
        kind: 'payment_failed',
        reason: 'abandoned',
      });
    });

    it.each([
      ['charge.refunded', { refunded: true, payment_intent: 'pi_123' }],
      ['refund.updated', { status: 'succeeded', payment_intent: 'pi_123' }],
    ])('traduit un remboursement confirmé (%s)', (type, object) => {
      const { body, headers } = signedWebhook(event(type, object));

      expect(provider.parseWebhook(body, headers)).toEqual({
        kind: 'refund_succeeded',
        eventId: 'evt_1',
        providerPaymentId: 'pi_123',
      });
    });

    it('ignore un remboursement partiel ou les autres événements', () => {
      const partial = signedWebhook(
        event('charge.refunded', { refunded: false, payment_intent: 'pi_1' }),
      );
      const other = signedWebhook(event('customer.created', { id: 'cus_1' }));

      expect(provider.parseWebhook(partial.body, partial.headers).kind).toBe(
        'ignored',
      );
      expect(provider.parseWebhook(other.body, other.headers).kind).toBe(
        'ignored',
      );
    });

    it('refuse une signature invalide ou absente', () => {
      const forged = signedWebhook(
        event('payment_intent.succeeded', { id: 'pi_123' }),
        'whsec_autre',
      );

      expect(() => provider.parseWebhook(forged.body, forged.headers)).toThrow(
        InvalidWebhookError,
      );
      expect(() => provider.parseWebhook(forged.body, {})).toThrow(
        InvalidWebhookError,
      );
    });

    it('refuse un corps modifié après signature', () => {
      const { headers } = signedWebhook(
        event('payment_intent.succeeded', { id: 'pi_123' }),
      );
      const tampered = Buffer.from(
        JSON.stringify(event('payment_intent.succeeded', { id: 'pi_999' })),
      );

      expect(() => provider.parseWebhook(tampered, headers)).toThrow(
        InvalidWebhookError,
      );
    });
  });
});
