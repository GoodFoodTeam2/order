import { Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from '../auth/auth.module';
import { OrdersModule } from '../orders/orders.module';
import {
  OrderEvent,
  OrderEventSchema,
} from '../orders/schemas/order-event.schema';
import { BackOfficePaymentsController } from './back-office-payments.controller';
import { PaymentWebhooksController } from './payment-webhooks.controller';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { FakePaymentProvider } from './providers/fake-payment.provider';
import {
  PAYMENT_PROVIDER,
  PaymentProvider,
} from './providers/payment-provider';
import { StripePaymentProvider } from './providers/stripe-payment.provider';
import {
  OrderPayment,
  OrderPaymentSchema,
} from './schemas/order-payment.schema';

/** Choix du prestataire par configuration : `stripe` (par défaut) ou `fake` (développement). */
export function createPaymentProvider(config: ConfigService): PaymentProvider {
  const name = config.get<string>('PAYMENT_PROVIDER') ?? 'stripe';

  if (name === 'fake') {
    if (config.get<string>('NODE_ENV') === 'production') {
      throw new Error('PAYMENT_PROVIDER=fake est interdit en production');
    }
    new Logger('PaymentsModule').warn(
      'Prestataire de paiement SIMULÉ : aucun paiement réel (npm run payment:simulate).',
    );
    return new FakePaymentProvider(
      config.get<string>('PAYMENT_WEBHOOK_SECRET') ?? 'dev-webhook-secret',
    );
  }

  if (name === 'stripe') {
    const secretKey = config.get<string>('STRIPE_SECRET_KEY');
    const webhookSecret = config.get<string>('STRIPE_WEBHOOK_SECRET');
    if (!secretKey || !webhookSecret) {
      throw new Error(
        'STRIPE_SECRET_KEY et STRIPE_WEBHOOK_SECRET sont obligatoires avec PAYMENT_PROVIDER=stripe',
      );
    }
    return new StripePaymentProvider(secretKey, webhookSecret);
  }

  throw new Error(`Prestataire de paiement inconnu : ${name}`);
}

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: OrderPayment.name, schema: OrderPaymentSchema },
      { name: OrderEvent.name, schema: OrderEventSchema },
    ]),
    AuthModule,
    OrdersModule,
  ],
  controllers: [
    PaymentsController,
    PaymentWebhooksController,
    BackOfficePaymentsController,
  ],
  providers: [
    PaymentsService,
    {
      provide: PAYMENT_PROVIDER,
      inject: [ConfigService],
      useFactory: createPaymentProvider,
    },
  ],
})
export class PaymentsModule {}
