import { INestApplication } from '@nestjs/common';
import { getConnectionToken } from '@nestjs/mongoose';
import { Connection } from 'mongoose';
import * as request from 'supertest';
import { App } from 'supertest/types';
import { UserRole } from '../src/auth/user-role.enum';
import { CartResponseDto } from '../src/carts/dto/cart-response.dto';
import { CatalogueClient } from '../src/catalogue/catalogue.client';
import { uuidv7 } from '../src/common/uuid-v7';
import { bearer, signTestToken, useTestAuthKeys } from './utils/auth-tokens';
import {
  BACON,
  BURGER,
  FakeCatalogueClient,
  FRIES,
  OTHER_RESTAURANT_ID,
  RARE,
  RESTAURANT,
} from './utils/catalogue-fixtures';
import { createTestApp } from './utils/create-test-app';

describe('Panier (e2e)', () => {
  let app: INestApplication<App>;
  let connection: Connection;

  // Un client neuf par test : les paniers ne se mélangent pas entre les tests
  let customerId: string;
  let auth: string;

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
    customerId = uuidv7();
    auth = bearer(signTestToken({ sub: customerId, role: UserRole.CLIENT }));
  });

  afterAll(async () => {
    await connection.collection('carts').deleteMany({});
    await app.close();
  });

  const http = () => request(app.getHttpServer());
  const cartOf = (response: request.Response) =>
    response.body as CartResponseDto;

  const addBurger = () =>
    http()
      .post('/v1/cart/items')
      .set('Authorization', auth)
      .send({
        restaurantId: RESTAURANT.id,
        productId: BURGER.id,
        choiceIds: [RARE, BACON],
      });

  describe('authentification', () => {
    it('refuse une requête sans jeton (401)', () =>
      http().get('/v1/cart').expect(401));

    it('refuse un franchisé (403)', () =>
      http()
        .get('/v1/cart')
        .set(
          'Authorization',
          bearer(signTestToken({ sub: uuidv7(), role: UserRole.FRANCHISEE })),
        )
        .expect(403));
  });

  it('parcours complet : ajout, modification, suppression, total recalculé', async () => {
    await http()
      .get('/v1/cart')
      .set('Authorization', auth)
      .expect(200)
      .expect(({ body }) => {
        expect(body).toMatchObject({ id: null, items: [], itemsTotalCents: 0 });
      });

    const added = cartOf(await addBurger().expect(201));
    expect(added).toMatchObject({
      restaurant: { id: RESTAURANT.id, currencyCode: 'EUR' },
      itemsTotalCents: 1340,
    });

    const withFries = cartOf(
      await http()
        .post('/v1/cart/items')
        .set('Authorization', auth)
        .send({ restaurantId: RESTAURANT.id, productId: FRIES.id, quantity: 2 })
        .expect(201),
    );
    expect(withFries.itemsTotalCents).toBe(1340 + 700);
    const friesLine = withFries.items.find(
      (item) => item.productId === FRIES.id,
    )!;

    const updated = cartOf(
      await http()
        .patch(`/v1/cart/items/${friesLine.id}`)
        .set('Authorization', auth)
        .send({ quantity: 3 })
        .expect(200),
    );
    expect(updated.itemsTotalCents).toBe(1340 + 1050);

    const removed = cartOf(
      await http()
        .delete(`/v1/cart/items/${friesLine.id}`)
        .set('Authorization', auth)
        .expect(200),
    );
    expect(removed.itemsTotalCents).toBe(1340);

    // Nouvelle connexion (nouveau jeton, même client) : le panier est conservé
    const newSession = bearer(
      signTestToken({ sub: customerId, role: UserRole.CLIENT }),
    );
    await http()
      .get('/v1/cart')
      .set('Authorization', newSession)
      .expect(200)
      .expect((response) => {
        expect(cartOf(response).items).toHaveLength(1);
        expect(cartOf(response).itemsTotalCents).toBe(1340);
      });

    await http()
      .delete('/v1/cart')
      .set('Authorization', auth)
      .expect(200)
      .expect((response) => expect(cartOf(response).items).toEqual([]));
  });

  it('refuse un produit d’un autre restaurant (409)', async () => {
    await addBurger().expect(201);

    await http()
      .post('/v1/cart/items')
      .set('Authorization', auth)
      .send({ restaurantId: OTHER_RESTAURANT_ID, productId: FRIES.id })
      .expect(409);
  });

  it.each([
    ['un champ inconnu', { priceCents: 1 }],
    ['une quantité nulle', { quantity: 0 }],
    ['un identifiant de choix invalide', { choiceIds: ['bacon'] }],
  ])('refuse %s (400)', (_case, extra) =>
    http()
      .post('/v1/cart/items')
      .set('Authorization', auth)
      .send({ restaurantId: RESTAURANT.id, productId: FRIES.id, ...extra })
      .expect(400),
  );

  it('renvoie 404 pour un article absent du panier', () =>
    http()
      .patch(`/v1/cart/items/${uuidv7()}`)
      .set('Authorization', auth)
      .send({ quantity: 2 })
      .expect(404));
});
