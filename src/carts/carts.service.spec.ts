import {
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { createConnection, Error as MongooseError, Model } from 'mongoose';
import {
  BACON,
  BURGER,
  CHEDDAR,
  FakeCatalogueClient,
  FRIES,
  OTHER_RESTAURANT_ID,
  OUT_OF_STOCK,
  RARE,
  RESTAURANT,
} from '../../test/utils/catalogue-fixtures';
import { CatalogueClient } from '../catalogue/catalogue.client';
import { CartsService } from './carts.service';
import { Cart, CartSchema } from './schemas/cart.schema';

const CUSTOMER = '01a181e3-dd40-7f7a-b7c4-3a8f6a2b5b04';
const OTHER_CUSTOMER = '01a181e3-dd41-7a24-b712-d0d74a73fa8a';
const UNKNOWN_ITEM = '01a181f2-eeee-7000-8000-000000000000';

/**
 * Modèle Mongoose réel (schéma, valeurs par défaut, validation) branché sur un
 * stockage en mémoire : aucune base n'est nécessaire pour les tests unitaires.
 */
function createInMemoryCartModel() {
  const connection = createConnection();
  const CartModel = connection.model<Cart>(Cart.name, CartSchema);
  const store = new Map<string, object>();

  jest.spyOn(CartModel.prototype, 'save').mockImplementation(async function (
    this: InstanceType<typeof CartModel>,
  ) {
    await this.validate();
    const now = new Date();
    this.createdAt ??= now;
    this.updatedAt = now;
    store.set(this.customerId, this.toObject());
    return this;
  });

  const byCustomer = (filter: { customerId: string }) =>
    store.get(filter.customerId);

  jest.spyOn(CartModel, 'findOne').mockImplementation(((filter: {
    customerId: string;
  }) => {
    const raw = byCustomer(filter);
    const result = {
      exec: () =>
        Promise.resolve(raw ? CartModel.hydrate(structuredClone(raw)) : null),
      lean: () => ({
        exec: () => Promise.resolve(raw ? structuredClone(raw) : null),
      }),
    };
    return result;
  }) as unknown as Model<Cart>['findOne']);

  return { CartModel, store };
}

describe('CartsService', () => {
  let service: CartsService;
  let catalogue: FakeCatalogueClient;
  let store: Map<string, object>;
  let CartModel: ReturnType<typeof createInMemoryCartModel>['CartModel'];

  beforeEach(() => {
    const inMemory = createInMemoryCartModel();
    store = inMemory.store;
    CartModel = inMemory.CartModel;
    catalogue = new FakeCatalogueClient();
    service = new CartsService(
      inMemory.CartModel,
      catalogue as unknown as CatalogueClient,
    );
  });

  afterEach(() => jest.restoreAllMocks());

  const addBurger = (choiceIds = [RARE, BACON], quantity?: number) =>
    service.addItem(CUSTOMER, {
      restaurantId: RESTAURANT.id,
      productId: BURGER.id,
      choiceIds,
      quantity,
    });

  const addFries = (quantity?: number) =>
    service.addItem(CUSTOMER, {
      restaurantId: RESTAURANT.id,
      productId: FRIES.id,
      quantity,
    });

  describe('consultation', () => {
    it('renvoie un panier vide si le client n’a jamais rien ajouté', async () => {
      await expect(service.getCart(CUSTOMER)).resolves.toEqual({
        id: null,
        restaurant: null,
        items: [],
        itemsCount: 0,
        itemsTotalCents: 0,
        updatedAt: null,
      });
    });

    it('conserve le panier entre deux connexions (persisté par client)', async () => {
      await addFries(2);

      const cart = await service.getCart(CUSTOMER);
      expect(cart.items).toHaveLength(1);
      expect(cart.itemsTotalCents).toBe(700);
      await expect(service.getCart(OTHER_CUSTOMER)).resolves.toMatchObject({
        items: [],
      });
    });
  });

  describe('ajout', () => {
    it('ajoute un article au prix du Catalogue, suppléments compris', async () => {
      const cart = await addBurger();

      expect(cart.restaurant).toEqual({
        id: RESTAURANT.id,
        name: 'Smash Capitole',
        currencyCode: 'EUR',
      });
      expect(cart.items).toEqual([
        expect.objectContaining({
          productId: BURGER.id,
          name: 'Le Classic Smash',
          basePriceCents: 1190,
          unitPriceCents: 1340,
          quantity: 1,
          lineTotalCents: 1340,
        }),
      ]);
      expect(cart.items[0].id).toEqual(expect.any(String));
      expect(cart.itemsTotalCents).toBe(1340);
    });

    it('cumule les quantités d’un même produit avec les mêmes choix', async () => {
      await addBurger([RARE, BACON]);
      const cart = await addBurger([BACON, RARE], 2);

      expect(cart.items).toHaveLength(1);
      expect(cart.items[0].quantity).toBe(3);
      expect(cart.itemsTotalCents).toBe(3 * 1340);
      expect(cart.itemsCount).toBe(3);
    });

    it('crée une ligne distincte pour des choix différents', async () => {
      await addBurger([RARE, BACON]);
      const cart = await addBurger([RARE, CHEDDAR]);

      expect(cart.items).toHaveLength(2);
      expect(cart.itemsTotalCents).toBe(1340 + 1290);
    });

    it('applique le prix le plus récent du Catalogue à une ligne existante', async () => {
      await addFries();
      jest
        .spyOn(catalogue, 'getProduct')
        .mockResolvedValue({ ...FRIES, priceCents: 400 });

      const cart = await addFries();
      expect(cart.items[0]).toMatchObject({ quantity: 2, lineTotalCents: 800 });
    });

    it('refuse un produit d’un autre restaurant tant que le panier n’est pas vide', async () => {
      await addFries();

      await expect(
        service.addItem(CUSTOMER, {
          restaurantId: OTHER_RESTAURANT_ID,
          productId: FRIES.id,
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('refuse un produit introuvable', async () => {
      await expect(
        service.addItem(CUSTOMER, {
          restaurantId: OTHER_RESTAURANT_ID,
          productId: FRIES.id,
        }),
      ).rejects.toThrow(NotFoundException);
    });

    it('refuse un produit en rupture', async () => {
      await expect(
        service.addItem(CUSTOMER, {
          restaurantId: RESTAURANT.id,
          productId: OUT_OF_STOCK.id,
        }),
      ).rejects.toThrow(UnprocessableEntityException);
    });

    it('refuse de dépasser la quantité maximale par ligne', async () => {
      await addFries(98);

      await expect(addFries(2)).rejects.toThrow(UnprocessableEntityException);
    });

    it('propage l’indisponibilité du Catalogue sans modifier le panier', async () => {
      jest
        .spyOn(catalogue, 'getProduct')
        .mockRejectedValue(new ServiceUnavailableException());

      await expect(addFries()).rejects.toThrow(ServiceUnavailableException);
      expect(store.size).toBe(0);
    });
  });

  describe('modification et suppression', () => {
    it('recalcule le total quand la quantité change', async () => {
      await addFries();
      const { items } = await addBurger();
      const burgerLine = items.find((item) => item.productId === BURGER.id)!;

      const cart = await service.updateItem(CUSTOMER, burgerLine.id, {
        quantity: 3,
      });

      expect(cart.itemsTotalCents).toBe(350 + 3 * 1340);
      expect(cart.itemsCount).toBe(4);
    });

    it('supprime un article et recalcule le total', async () => {
      await addFries();
      const { items } = await addBurger();
      const friesLine = items.find((item) => item.productId === FRIES.id)!;

      const cart = await service.removeItem(CUSTOMER, friesLine.id);

      expect(cart.items.map((item) => item.productId)).toEqual([BURGER.id]);
      expect(cart.itemsTotalCents).toBe(1340);
    });

    it('libère le restaurant quand le dernier article est supprimé', async () => {
      const { items } = await addFries();

      const cart = await service.removeItem(CUSTOMER, items[0].id);

      expect(cart).toMatchObject({
        restaurant: null,
        items: [],
        itemsTotalCents: 0,
      });
    });

    it.each([
      [
        'modifier',
        (s: CartsService) =>
          s.updateItem(CUSTOMER, UNKNOWN_ITEM, { quantity: 2 }),
      ],
      ['supprimer', (s: CartsService) => s.removeItem(CUSTOMER, UNKNOWN_ITEM)],
    ])(
      'renvoie 404 pour %s un article absent du panier',
      async (_case, act) => {
        await addFries();

        await expect(act(service)).rejects.toThrow(NotFoundException);
      },
    );

    it('vide le panier', async () => {
      await addFries();
      await addBurger();

      const cart = await service.clear(CUSTOMER);

      expect(cart).toMatchObject({
        items: [],
        itemsTotalCents: 0,
        restaurant: null,
      });
      await expect(service.getCart(CUSTOMER)).resolves.toMatchObject({
        items: [],
      });
    });
  });

  it('signale un conflit si le panier a été modifié entre-temps', async () => {
    await addFries();
    jest
      .spyOn(CartModel.prototype, 'save')
      .mockRejectedValueOnce(
        new MongooseError.VersionError(
          { _doc: { _id: 'cart' } } as never,
          0,
          [],
        ),
      );

    await expect(addFries()).rejects.toThrow(ConflictException);
  });
});
