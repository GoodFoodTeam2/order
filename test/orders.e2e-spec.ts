import { INestApplication } from '@nestjs/common';
import { getConnectionToken } from '@nestjs/mongoose';
import { Connection } from 'mongoose';
import request from 'supertest';
import { App } from 'supertest/types';
import { UserRole } from '../src/auth/user-role.enum';
import { CatalogueClient } from '../src/catalogue/catalogue.client';
import { uuidv7 } from '../src/common/uuid-v7';
import { OrderResponseDto } from '../src/orders/dto/order-response.dto';
import { PromotionType } from '../src/promotions/promotion-type.enum';
import { bearer, signTestToken, useTestAuthKeys } from './utils/auth-tokens';
import {
  BACON,
  BURGER,
  FakeCatalogueClient,
  FRIES,
  RARE,
  RESTAURANT,
} from './utils/catalogue-fixtures';
import { createTestApp } from './utils/create-test-app';

const CHECKOUT = {
  customer: {
    firstName: 'Camille',
    lastName: 'Martin',
    email: 'camille@example.com',
    phone: '+33612345678',
  },
  shippingAddress: {
    line1: '12 rue du Taur',
    postalCode: '31000',
    city: 'Toulouse',
    countryIsoCode: 'FR',
  },
};

describe('Commandes (e2e)', () => {
  let app: INestApplication<App>;
  let connection: Connection;
  let customerId: string;
  let auth: string;
  const promoCode = `E2E${Date.now()}`;

  beforeAll(async () => {
    useTestAuthKeys();
    app = await createTestApp((builder) =>
      builder
        .overrideProvider(CatalogueClient)
        .useValue(new FakeCatalogueClient()),
    );
    connection = app.get<Connection>(getConnectionToken());
    await connection.collection('promotions').insertOne({
      _id: uuidv7() as never,
      code: promoCode,
      label: '-10 %',
      type: PromotionType.PERCENTAGE,
      value: 10,
      restaurantId: RESTAURANT.id,
      minimumItemsTotalCents: 0,
      startsAt: new Date('2026-01-01'),
      endsAt: null,
      isActive: true,
    });
  });

  beforeEach(() => {
    customerId = uuidv7();
    auth = bearer(signTestToken({ sub: customerId, role: UserRole.CLIENT }));
  });

  afterAll(async () => {
    await connection.collection('promotions').deleteMany({ code: promoCode });
    await app.close();
  });

  const http = () => request(app.getHttpServer());
  const orderOf = (response: request.Response) =>
    response.body as OrderResponseDto;

  it.each([
    { latitude: 91, longitude: 1.44 },
    { latitude: 43.6, longitude: -181 },
    { latitude: 43.6 },
    { longitude: 1.44 },
  ])(
    'refuse les coordonnées de livraison invalides : %j',
    async (coordinates) => {
      await http()
        .post('/v1/orders')
        .set('Authorization', auth)
        .send({
          ...CHECKOUT,
          shippingAddress: { ...CHECKOUT.shippingAddress, ...coordinates },
        })
        .expect(400);
    },
  );

  it('conserve les coordonnées dans la commande et son événement de création', async () => {
    await fillCart();
    const coordinates = { latitude: 43.6, longitude: 1.44 };
    const order = orderOf(
      await http()
        .post('/v1/orders')
        .set('Authorization', auth)
        .send({
          ...CHECKOUT,
          shippingAddress: { ...CHECKOUT.shippingAddress, ...coordinates },
        })
        .expect(201),
    );
    const fetched = orderOf(
      await http()
        .get(`/v1/orders/${order.id}`)
        .set('Authorization', auth)
        .expect(200),
    );
    expect(fetched.shippingAddress).toMatchObject(coordinates);
    const event = await connection
      .collection('order_events')
      .findOne({ orderId: order.id, type: 'order.created' });
    expect(event).toMatchObject({
      payload: { delivery: { address: coordinates } },
    });
  });

  async function fillCart() {
    await http()
      .post('/v1/cart/items')
      .set('Authorization', auth)
      .send({
        restaurantId: RESTAURANT.id,
        productId: BURGER.id,
        choiceIds: [RARE, BACON],
        quantity: 2,
      })
      .expect(201);
    await http()
      .post('/v1/cart/items')
      .set('Authorization', auth)
      .send({ restaurantId: RESTAURANT.id, productId: FRIES.id, quantity: 2 })
      .expect(201);
  }

  it('valide le panier : total calculé, promotion appliquée, panier vidé, événement enregistré', async () => {
    await fillCart();

    const order = orderOf(
      await http()
        .post('/v1/orders')
        .set('Authorization', auth)
        .send({ ...CHECKOUT, promotionCode: promoCode.toLowerCase() })
        .expect(201),
    );

    expect(order).toMatchObject({
      status: 'created',
      itemsTotalCents: 3380,
      shippingTotalCents: 250,
      discountTotalCents: 338,
      grandTotalCents: 3380 + 250 - 338,
    });

    await http()
      .get('/v1/cart')
      .set('Authorization', auth)
      .expect(200)
      .expect((response) =>
        expect((response.body as { items: unknown[] }).items).toEqual([]),
      );

    const events = await connection
      .collection('order_events')
      .find({ orderId: order.id })
      .toArray();
    expect(events).toEqual([
      expect.objectContaining({ type: 'order.created' }),
    ]);

    await http()
      .get(`/v1/orders/${order.id}`)
      .set('Authorization', auth)
      .expect(200);
    await http()
      .get(`/v1/orders/${order.id}`)
      .set(
        'Authorization',
        bearer(signTestToken({ sub: uuidv7(), role: UserRole.CLIENT })),
      )
      .expect(404);
  });

  it('affiche l’historique paginé du client, sans les commandes des autres', async () => {
    const placeOrder = async () => {
      await fillCart();
      return orderOf(
        await http()
          .post('/v1/orders')
          .set('Authorization', auth)
          .send(CHECKOUT)
          .expect(201),
      );
    };
    const older = await placeOrder();
    const newer = await placeOrder();

    const firstPage = await http()
      .get('/v1/orders?limit=1')
      .set('Authorization', auth)
      .expect(200);
    expect(firstPage.body).toMatchObject({
      items: [{ id: newer.id }],
      page: 1,
      limit: 1,
      total: 2,
      totalPages: 2,
    });
    await http()
      .get('/v1/orders?limit=1&page=2&status=created')
      .set('Authorization', auth)
      .expect(200)
      .expect((response) =>
        expect(response.body).toMatchObject({ items: [{ id: older.id }] }),
      );

    // Un autre client ne voit rien de cet historique
    await http()
      .get('/v1/orders')
      .set(
        'Authorization',
        bearer(signTestToken({ sub: uuidv7(), role: UserRole.CLIENT })),
      )
      .expect(200)
      .expect((response) =>
        expect(response.body).toMatchObject({ items: [], total: 0 }),
      );
    await http()
      .get('/v1/orders?limit=500')
      .set('Authorization', auth)
      .expect(400);
  });

  it('le franchisé suit les commandes de son restaurant uniquement', async () => {
    await fillCart();
    const order = orderOf(
      await http()
        .post('/v1/orders')
        .set('Authorization', auth)
        .send(CHECKOUT)
        .expect(201),
    );
    // Paiement accepté (testé dans payments.e2e-spec.ts)
    await connection
      .collection('orders')
      .updateOne(
        { _id: order.id as never },
        { $set: { status: 'paid', paidAt: new Date() } },
      );
    const franchisee = bearer(
      signTestToken({
        sub: uuidv7(),
        role: UserRole.FRANCHISEE,
        restaurantId: RESTAURANT.id,
      }),
    );
    const otherFranchisee = bearer(
      signTestToken({
        sub: uuidv7(),
        role: UserRole.FRANCHISEE,
        restaurantId: uuidv7(),
      }),
    );
    const base = `/v1/back-office/restaurants/${RESTAURANT.id}/orders`;

    await http()
      .get(`${base}?status=paid&status=preparing&limit=100`)
      .set('Authorization', franchisee)
      .expect(200)
      .expect((response) => {
        const ids = (response.body as { items: OrderResponseDto[] }).items.map(
          (item) => item.id,
        );
        expect(ids).toContain(order.id);
      });
    await http()
      .patch(`${base}/${order.id}/status`)
      .set('Authorization', franchisee)
      .send({ status: 'preparing' })
      .expect(200)
      .expect((response) => {
        expect(orderOf(response).status).toBe('preparing');
        expect(typeof orderOf(response).preparingAt).toBe('string');
      });
    await http()
      .patch(`${base}/${order.id}/status`)
      .set('Authorization', franchisee)
      .send({ status: 'completed' })
      .expect(200);
    // Statut réservé : l'annulation d'une commande payée passe par le remboursement
    await http()
      .patch(`${base}/${order.id}/status`)
      .set('Authorization', franchisee)
      .send({ status: 'cancelled' })
      .expect(400);

    // Autre franchisé, client : accès refusé ; commande hors de ce restaurant : 404
    await http().get(base).set('Authorization', otherFranchisee).expect(403);
    await http()
      .patch(`${base}/${order.id}/status`)
      .set('Authorization', otherFranchisee)
      .send({ status: 'completed' })
      .expect(403);
    await http().get(base).set('Authorization', auth).expect(403);
    await http()
      .get(`/v1/back-office/restaurants/${uuidv7()}/orders/${order.id}`)
      .set(
        'Authorization',
        bearer(signTestToken({ sub: uuidv7(), role: UserRole.ADMIN })),
      )
      .expect(404);

    const audit = await connection
      .collection('order_audit_logs')
      .find({ orderId: order.id, actorType: 'franchisee' })
      .toArray();
    expect(audit).toHaveLength(2);
  });

  it('suit le cycle de vie : annulation par le client, transitions contrôlées', async () => {
    await fillCart();
    const order = orderOf(
      await http()
        .post('/v1/orders')
        .set('Authorization', auth)
        .send(CHECKOUT)
        .expect(201),
    );
    const admin = bearer(
      signTestToken({ sub: uuidv7(), role: UserRole.ADMIN }),
    );

    // Pas de préparation avant paiement
    await http()
      .patch(`/v1/back-office/orders/${order.id}/status`)
      .set('Authorization', admin)
      .send({ status: 'preparing' })
      .expect(422);
    // `paid` est réservé au paiement
    await http()
      .patch(`/v1/back-office/orders/${order.id}/status`)
      .set('Authorization', admin)
      .send({ status: 'paid' })
      .expect(400);
    // Route back-office interdite au client
    await http()
      .patch(`/v1/back-office/orders/${order.id}/status`)
      .set('Authorization', auth)
      .send({ status: 'cancelled' })
      .expect(403);

    await http()
      .post(`/v1/orders/${order.id}/cancel`)
      .set('Authorization', auth)
      .expect(200)
      .expect((response) => {
        const cancelled = orderOf(response);
        expect(cancelled.status).toBe('cancelled');
        expect(typeof cancelled.cancelledAt).toBe('string');
        expect(cancelled.paidAt).toBeNull();
      });
    await http()
      .post(`/v1/orders/${order.id}/cancel`)
      .set('Authorization', auth)
      .expect(422);
  });

  it.each([
    ['un panier vide', {}, 422],
    [
      'un téléphone invalide',
      { customer: { ...CHECKOUT.customer, phone: '06' } },
      400,
    ],
    [
      'un pays invalide',
      {
        shippingAddress: { ...CHECKOUT.shippingAddress, countryIsoCode: 'XX' },
      },
      400,
    ],
    ['un code promo inconnu', { promotionCode: 'INCONNU' }, 422],
    [
      'une heure de livraison sans fuseau',
      { requestedDeliveryAt: '2030-01-01T12:00:00' },
      400,
    ],
    [
      'une heure de livraison sans heure',
      { requestedDeliveryAt: '2030-01-01' },
      400,
    ],
    [
      'une heure de livraison passée',
      { requestedDeliveryAt: '2026-01-01T12:00:00Z' },
      422,
    ],
    ['une adresse de livraison absente', { shippingAddress: undefined }, 400],
    ['des coordonnées client absentes', { customer: undefined }, 400],
  ])('refuse %s', async (label, overrides, status) => {
    if (label !== 'un panier vide') {
      await fillCart();
    }
    await http()
      .post('/v1/orders')
      .set('Authorization', auth)
      .send({ ...CHECKOUT, ...overrides })
      .expect(status);
  });
});
