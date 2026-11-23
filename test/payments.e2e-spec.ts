import { INestApplication } from '@nestjs/common';
import { getConnectionToken } from '@nestjs/mongoose';
import { Connection } from 'mongoose';
import * as request from 'supertest';
import { App } from 'supertest/types';
import { UserRole } from '../src/auth/user-role.enum';
import { CatalogueClient } from '../src/catalogue/catalogue.client';
import { uuidv7 } from '../src/common/uuid-v7';
import { OrderResponseDto } from '../src/orders/dto/order-response.dto';
import {
  PaymentResponseDto,
  PaymentSessionResponseDto,
} from '../src/payments/dto/payment-response.dto';
import {
  FAKE_SIGNATURE_HEADER,
  FakeWebhookType,
  signFakeWebhook,
} from '../src/payments/providers/fake-payment.provider';
import { bearer, signTestToken, useTestAuthKeys } from './utils/auth-tokens';
import {
  BURGER,
  FakeCatalogueClient,
  FRIES,
  RARE,
  RESTAURANT,
} from './utils/catalogue-fixtures';
import { createTestApp } from './utils/create-test-app';
import { CHECKOUT } from './utils/order-testing';

describe('Paiements (e2e)', () => {
  let app: INestApplication<App>;
  let connection: Connection;
  let auth: string;
  const admin = () =>
    bearer(signTestToken({ sub: uuidv7(), role: UserRole.ADMIN }));

  beforeAll(async () => {
    useTestAuthKeys();
    app = await createTestApp((builder) =>
      builder
        .overrideProvider(CatalogueClient)
        .useValue(new FakeCatalogueClient()),
    );
    connection = app.get<Connection>(getConnectionToken());
  });

  beforeEach(() => {
    auth = bearer(signTestToken({ sub: uuidv7(), role: UserRole.CLIENT }));
  });

  afterAll(() => app.close());

  const http = () => request(app.getHttpServer());

  async function placeOrder(): Promise<OrderResponseDto> {
    await http()
      .post('/v1/cart/items')
      .set('Authorization', auth)
      .send({
        restaurantId: RESTAURANT.id,
        productId: BURGER.id,
        choiceIds: [RARE],
      })
      .expect(201);
    await http()
      .post('/v1/cart/items')
      .set('Authorization', auth)
      .send({ restaurantId: RESTAURANT.id, productId: FRIES.id })
      .expect(201);
    const response = await http()
      .post('/v1/orders')
      .set('Authorization', auth)
      .send(CHECKOUT)
      .expect(201);
    return response.body as OrderResponseDto;
  }

  async function startPayment(orderId: string) {
    const response = await http()
      .post(`/v1/orders/${orderId}/payments`)
      .set('Authorization', auth)
      .expect(201);
    return response.body as PaymentSessionResponseDto;
  }

  async function authorizationOf(paymentId: string): Promise<string> {
    const payment = await connection
      .collection('order_payments')
      .findOne({ _id: paymentId as never });
    return payment!.authorizationId as string;
  }

  function webhook(
    type: FakeWebhookType,
    providerPaymentId: string,
    secret = process.env.PAYMENT_WEBHOOK_SECRET!,
  ) {
    const body = JSON.stringify({ id: uuidv7(), type, providerPaymentId });
    return http()
      .post('/v1/payments/webhook')
      .set('Content-Type', 'application/json')
      .set(FAKE_SIGNATURE_HEADER, signFakeWebhook(body, secret))
      .send(body);
  }

  const orderStatus = async (orderId: string) =>
    (
      (
        await http()
          .get(`/v1/orders/${orderId}`)
          .set('Authorization', auth)
          .expect(200)
      ).body as OrderResponseDto
    ).status;

  it('paiement accepté : la commande est validée uniquement après le webhook', async () => {
    const order = await placeOrder();
    const payment = await startPayment(order.id);
    expect(payment).toMatchObject({
      status: 'pending',
      amountCents: order.grandTotalCents,
    });
    expect(payment.clientSecret).toEqual(expect.any(String));
    await expect(orderStatus(order.id)).resolves.toBe('created');

    // Webhook mal signé : refusé, rien ne change
    await webhook(
      'payment.succeeded',
      await authorizationOf(payment.id),
      'faux-secret',
    ).expect(400);
    await expect(orderStatus(order.id)).resolves.toBe('created');

    await webhook(
      'payment.succeeded',
      await authorizationOf(payment.id),
    ).expect(200);
    await expect(orderStatus(order.id)).resolves.toBe('paid');

    const payments = (
      await http()
        .get(`/v1/orders/${order.id}/payments`)
        .set('Authorization', auth)
        .expect(200)
    ).body as PaymentResponseDto[];
    expect(payments.map((item) => item.status)).toEqual(['accepted']);

    // Heure de paiement datée sur la commande (utile à la Livraison)
    const paidOrder = (
      await http()
        .get(`/v1/orders/${order.id}`)
        .set('Authorization', auth)
        .expect(200)
    ).body as OrderResponseDto;
    expect(typeof paidOrder.paidAt).toBe('string');
    expect(
      Math.abs(
        new Date(paidOrder.paidAt!).getTime() -
          new Date(payments[0].acceptedAt!).getTime(),
      ),
    ).toBeLessThan(1000);
  });

  it('paiement refusé puis nouvel essai', async () => {
    const order = await placeOrder();
    const refused = await startPayment(order.id);
    await webhook('payment.failed', await authorizationOf(refused.id)).expect(
      200,
    );
    await expect(orderStatus(order.id)).resolves.toBe('created');

    const retry = await startPayment(order.id);
    await webhook('payment.succeeded', await authorizationOf(retry.id)).expect(
      200,
    );
    await expect(orderStatus(order.id)).resolves.toBe('paid');
  });

  it('remboursement par un administrateur : paiement remboursé, commande annulée', async () => {
    const order = await placeOrder();
    const payment = await startPayment(order.id);
    await webhook(
      'payment.succeeded',
      await authorizationOf(payment.id),
    ).expect(200);

    // Une commande payée ne s'annule pas sans remboursement
    await http()
      .patch(`/v1/back-office/orders/${order.id}/status`)
      .set('Authorization', admin())
      .send({ status: 'cancelled' })
      .expect(409);

    await http()
      .post(`/v1/back-office/orders/${order.id}/refund`)
      .set('Authorization', admin())
      .expect(200)
      .expect((response) =>
        expect((response.body as PaymentResponseDto).status).toBe('refunded'),
      );
    await expect(orderStatus(order.id)).resolves.toBe('cancelled');
  });

  it('refuse le paiement de la commande d’un autre client (404)', async () => {
    const order = await placeOrder();

    await http()
      .post(`/v1/orders/${order.id}/payments`)
      .set(
        'Authorization',
        bearer(signTestToken({ sub: uuidv7(), role: UserRole.CLIENT })),
      )
      .expect(404);
  });
});
