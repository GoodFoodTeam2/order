import { ConfigService } from '@nestjs/config';
import { canTransitionPayment, PaymentStatus } from './payment-status';
import { createPaymentProvider } from './payments.module';
import { FakePaymentProvider } from './providers/fake-payment.provider';
import { StripePaymentProvider } from './providers/stripe-payment.provider';

const { PENDING, ACCEPTED, REFUSED, REFUNDED } = PaymentStatus;

describe('statuts de paiement', () => {
  it.each([
    [PENDING, ACCEPTED],
    [PENDING, REFUSED],
    [REFUSED, ACCEPTED],
    [ACCEPTED, REFUNDED],
  ])('autorise %s → %s', (from, to) => {
    expect(canTransitionPayment(from, to)).toBe(true);
  });

  it.each([
    [PENDING, REFUNDED],
    [ACCEPTED, REFUSED],
    [REFUNDED, ACCEPTED],
    [REFUSED, REFUNDED],
  ])('refuse %s → %s', (from, to) => {
    expect(canTransitionPayment(from, to)).toBe(false);
  });
});

describe('createPaymentProvider', () => {
  const config = (values: Record<string, string>) =>
    ({ get: (key: string) => values[key] }) as unknown as ConfigService;

  it('utilise Stripe par défaut', () => {
    expect(
      createPaymentProvider(
        config({
          STRIPE_SECRET_KEY: 'sk_test',
          STRIPE_WEBHOOK_SECRET: 'whsec',
        }),
      ),
    ).toBeInstanceOf(StripePaymentProvider);
  });

  it('exige les clés Stripe', () => {
    expect(() => createPaymentProvider(config({}))).toThrow(
      /STRIPE_SECRET_KEY/,
    );
  });

  it('propose un prestataire simulé en développement', () => {
    expect(
      createPaymentProvider(config({ PAYMENT_PROVIDER: 'fake' })),
    ).toBeInstanceOf(FakePaymentProvider);
  });

  it('interdit le prestataire simulé en production', () => {
    expect(() =>
      createPaymentProvider(
        config({ PAYMENT_PROVIDER: 'fake', NODE_ENV: 'production' }),
      ),
    ).toThrow(/interdit en production/);
  });
});
