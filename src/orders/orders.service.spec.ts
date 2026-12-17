import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Connection, Model } from 'mongoose';
import {
  BACON,
  BURGER,
  FakeCatalogueClient,
  FRIES,
  RARE,
  RESTAURANT,
} from '../../test/utils/catalogue-fixtures';
import {
  createFakeConnection,
  createInMemoryModel,
} from '../../test/utils/in-memory-model';
import { CartsService } from '../carts/carts.service';
import { Cart, CartSchema } from '../carts/schemas/cart.schema';
import { CatalogueClient } from '../catalogue/catalogue.client';
import { PromotionType } from '../promotions/promotion-type.enum';
import { PromotionsService } from '../promotions/promotions.service';
import {
  Promotion,
  PromotionSchema,
} from '../promotions/schemas/promotion.schema';
import { CreateOrderDto } from './dto/create-order.dto';
import { OrderResponseDto } from './dto/order-response.dto';
import { OrderStatus } from './order-status';
import { OrdersService } from './orders.service';
import {
  ActorType,
  OrderAuditLog,
  OrderAuditLogSchema,
} from './schemas/order-audit-log.schema';
import { OrderEvent, OrderEventSchema } from './schemas/order-event.schema';
import { Order, OrderSchema } from './schemas/order.schema';

const CUSTOMER = '01a181e3-dd40-7f7a-b7c4-3a8f6a2b5b04';
const OTHER_CUSTOMER = '01a181e3-dd41-7a24-b712-d0d74a73fa8a';
const ADMIN = {
  type: ActorType.ADMIN,
  id: '01a181e3-dd42-7000-8000-000000000001',
};

const checkout: CreateOrderDto = {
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
    countryIsoCode: 'fr',
    instructions: 'Digicode 1234',
  },
};

describe('OrdersService', () => {
  let service: OrdersService;
  let carts: CartsService;
  let catalogue: FakeCatalogueClient;
  let connection: ReturnType<typeof createFakeConnection>;
  let promotionModel: Model<Promotion>;
  let orders: {
    all: () => Record<string, unknown>[];
    store: Map<string, Record<string, unknown>>;
  };
  let events: { all: () => Record<string, unknown>[] };
  let auditLogs: { all: () => Record<string, unknown>[] };

  beforeEach(() => {
    catalogue = new FakeCatalogueClient();
    const cartModel = createInMemoryModel<Cart>(Cart.name, CartSchema).model;
    carts = new CartsService(
      cartModel,
      catalogue as unknown as CatalogueClient,
    );
    const promotionStore = createInMemoryModel<Promotion>(
      Promotion.name,
      PromotionSchema,
    );
    promotionModel = promotionStore.model;
    const orderStore = createInMemoryModel<Order>(Order.name, OrderSchema);
    const eventStore = createInMemoryModel<OrderEvent>(
      OrderEvent.name,
      OrderEventSchema,
    );
    const auditStore = createInMemoryModel<OrderAuditLog>(
      OrderAuditLog.name,
      OrderAuditLogSchema,
    );
    orders = orderStore;
    events = eventStore;
    auditLogs = auditStore;
    connection = createFakeConnection();

    service = new OrdersService(
      orderStore.model,
      eventStore.model,
      auditStore.model,
      connection as unknown as Connection,
      carts,
      catalogue as unknown as CatalogueClient,
      new PromotionsService(promotionModel),
    );
  });

  afterEach(() => jest.restoreAllMocks());

  /** Panier type : 2 burgers (11,90 € + bacon 1,50 €) et 2 frites (3,50 €) = 33,80 €. */
  async function fillCart(customerId = CUSTOMER) {
    await carts.addItem(customerId, {
      restaurantId: RESTAURANT.id,
      productId: BURGER.id,
      choiceIds: [RARE, BACON],
      quantity: 2,
    });
    await carts.addItem(customerId, {
      restaurantId: RESTAURANT.id,
      productId: FRIES.id,
      quantity: 2,
    });
  }

  async function createOrder(dto: CreateOrderDto = checkout) {
    await fillCart();
    return service.createFromCart(CUSTOMER, dto, {
      ipAddress: '203.0.113.7',
      userAgent: 'jest',
    });
  }

  /** Commande du client datée explicitement, pour vérifier l'ordre des listes. */
  async function createOrderAt(createdAt: string, customerId = CUSTOMER) {
    await fillCart(customerId);
    const order = await service.createFromCart(customerId, checkout);
    orders.store.get(order.id)!.createdAt = new Date(createdAt);
    return order;
  }

  describe('validation du panier', () => {
    it('crée la commande avec le total calculé et vide le panier', async () => {
      const order = await createOrder();

      expect(order).toMatchObject({
        status: OrderStatus.CREATED,
        restaurantId: RESTAURANT.id,
        restaurantName: 'Smash Capitole',
        currency: 'EUR',
        itemsTotalCents: 3380,
        shippingTotalCents: 250,
        discountTotalCents: 0,
        taxTotalCents: 0,
        grandTotalCents: 3630,
        customer: { id: CUSTOMER, firstName: 'Camille', phone: '+33612345678' },
        shippingAddress: { city: 'Toulouse', countryIsoCode: 'FR' },
        billingAddress: { city: 'Toulouse' },
      });
      expect(order.orderNumber).toMatch(/^GF-\d{8}-[A-Z0-9]{6}$/);
      expect(order.items).toEqual([
        expect.objectContaining({
          productId: BURGER.id,
          unitPriceCents: 1340,
          quantity: 2,
          lineTotalCents: 2680,
        }),
        expect.objectContaining({ productId: FRIES.id, lineTotalCents: 700 }),
      ]);
      expect(order.createdAt).toBeInstanceOf(Date);
      expect(order.submittedAt).toBeInstanceOf(Date);
      expect(order).toMatchObject({
        paidAt: null,
        preparingAt: null,
        completedAt: null,
        cancelledAt: null,
      });

      await expect(carts.getCart(CUSTOMER)).resolves.toMatchObject({
        items: [],
        itemsTotalCents: 0,
      });
      expect(connection.transaction).toHaveBeenCalledTimes(1);
    });

    it('enregistre l’événement order.created à publier et l’audit', async () => {
      const order = await createOrder();

      expect(events.all()).toEqual([
        expect.objectContaining({
          orderId: order.id,
          type: 'order.created',
          publishedAt: null,
          payload: expect.objectContaining({
            orderId: order.id,
            restaurantId: RESTAURANT.id,
            totals: expect.objectContaining({
              grandTotalCents: 3630,
            }) as unknown,
          }) as unknown,
        }),
      ]);
      expect(auditLogs.all()).toEqual([
        expect.objectContaining({
          orderId: order.id,
          action: 'order.created',
          actorType: ActorType.CUSTOMER,
          actorId: CUSTOMER,
          ipAddress: '203.0.113.7',
          userAgent: 'jest',
        }),
      ]);
    });

    it('transmet à la Livraison l’heure de livraison choisie', async () => {
      // Début de créneau dans deux heures, aligné sur le quart d'heure
      const slot = new Date(
        Math.ceil((Date.now() + 2 * 3600_000) / 900_000) * 900_000,
      );

      const order = await createOrder({
        ...checkout,
        requestedDeliveryAt: slot.toISOString(),
      });

      expect(order.requestedDeliveryAt).toEqual(slot);
      expect(events.all()[0].payload).toMatchObject({
        delivery: {
          requestedAt: slot.toISOString(),
          address: expect.objectContaining({ city: 'Toulouse' }) as unknown,
        },
      });
    });

    it('livre dès que possible sans heure choisie', async () => {
      const order = await createOrder();

      expect(order.requestedDeliveryAt).toBeNull();
      expect(events.all()[0].payload).toMatchObject({
        delivery: { requestedAt: null },
      });
    });

    it('refuse une heure de livraison qui n’est pas un début de créneau, sans toucher au panier', async () => {
      const notASlot = new Date(
        Math.ceil((Date.now() + 2 * 3600_000) / 900_000) * 900_000 + 5 * 60_000,
      );

      await expect(
        createOrder({
          ...checkout,
          requestedDeliveryAt: notASlot.toISOString(),
        }),
      ).rejects.toThrow(UnprocessableEntityException);
      expect(orders.all()).toEqual([]);
      await expect(carts.getCart(CUSTOMER)).resolves.toMatchObject({
        items: [expect.anything(), expect.anything()],
      });
    });

    it('applique les promotions automatiques et le code saisi', async () => {
      await promotionModel.create({
        label: 'Livraison offerte',
        type: PromotionType.FREE_DELIVERY,
        restaurantId: RESTAURANT.id,
        startsAt: new Date('2026-01-01'),
      });
      await promotionModel.create({
        code: 'BIENVENUE10',
        label: '-10 %',
        type: PromotionType.PERCENTAGE,
        value: 10,
        startsAt: new Date('2026-01-01'),
      });

      const order = await createOrder({
        ...checkout,
        promotionCode: 'bienvenue10',
      });

      expect(order.promotions).toEqual([
        expect.objectContaining({
          label: 'Livraison offerte',
          discountCents: 250,
        }),
        expect.objectContaining({ code: 'BIENVENUE10', discountCents: 338 }),
      ]);
      expect(order).toMatchObject({
        discountTotalCents: 588,
        grandTotalCents: 3380 + 250 - 588,
      });
    });

    it('utilise les prix actuels du Catalogue', async () => {
      await fillCart();
      const reference = new FakeCatalogueClient();
      jest
        .spyOn(catalogue, 'getProduct')
        .mockImplementation(async (restaurantId: string, productId: string) => {
          const product = await reference.getProduct(restaurantId, productId);
          return product?.id === FRIES.id
            ? { ...product, priceCents: 400 }
            : product;
        });

      const order = await service.createFromCart(CUSTOMER, checkout);

      expect(order.itemsTotalCents).toBe(2680 + 800);
    });

    it('refuse un panier vide', async () => {
      await expect(service.createFromCart(CUSTOMER, checkout)).rejects.toThrow(
        UnprocessableEntityException,
      );
    });

    it('refuse une commande sous le montant minimal du restaurant', async () => {
      await carts.addItem(CUSTOMER, {
        restaurantId: RESTAURANT.id,
        productId: FRIES.id,
      });

      await expect(service.createFromCart(CUSTOMER, checkout)).rejects.toThrow(
        /Montant minimal/,
      );
    });

    it('refuse si un article n’est plus disponible, sans toucher au panier', async () => {
      await fillCart();
      jest
        .spyOn(catalogue, 'getProduct')
        .mockResolvedValueOnce({ ...BURGER, isAvailable: false });

      await expect(service.createFromCart(CUSTOMER, checkout)).rejects.toThrow(
        ConflictException,
      );
      expect(orders.all()).toHaveLength(0);
      await expect(carts.getCart(CUSTOMER)).resolves.toMatchObject({
        itemsCount: 4,
      });
    });

    it('refuse un code promo invalide, sans toucher au panier', async () => {
      await fillCart();

      await expect(
        service.createFromCart(CUSTOMER, {
          ...checkout,
          promotionCode: 'FAUX',
        }),
      ).rejects.toThrow(UnprocessableEntityException);
      expect(orders.all()).toHaveLength(0);
    });

    it('refuse un panier modifié pendant la validation', async () => {
      await fillCart();
      const cart = await carts.findForCheckout(CUSTOMER);
      jest
        .spyOn(carts, 'findForCheckout')
        .mockResolvedValue({ ...cart!, __v: cart!.__v - 1 });

      await expect(service.createFromCart(CUSTOMER, checkout)).rejects.toThrow(
        ConflictException,
      );
    });
  });

  describe('consultation', () => {
    it('renvoie la commande du client', async () => {
      const order = await createOrder();

      await expect(
        service.findForCustomer(CUSTOMER, order.id),
      ).resolves.toMatchObject({ id: order.id, grandTotalCents: 3630 });
    });

    it('ne montre pas la commande d’un autre client', async () => {
      const order = await createOrder();

      await expect(
        service.findForCustomer(OTHER_CUSTOMER, order.id),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('historique du client', () => {
    it('liste les commandes du client, des plus récentes aux plus anciennes', async () => {
      const first = await createOrderAt('2026-11-01T12:00:00Z');
      const third = await createOrderAt('2026-11-03T12:00:00Z');
      const second = await createOrderAt('2026-11-02T12:00:00Z');

      const page = await service.listForCustomer(CUSTOMER, {
        page: 1,
        limit: 20,
      });

      expect(page.items.map((order) => order.id)).toEqual([
        third.id,
        second.id,
        first.id,
      ]);
      expect(page).toMatchObject({
        page: 1,
        limit: 20,
        total: 3,
        totalPages: 1,
      });
      expect(page.items[0]).toMatchObject({
        customer: { id: CUSTOMER },
        grandTotalCents: third.grandTotalCents,
      });
    });

    it('pagine l’historique', async () => {
      const created: OrderResponseDto[] = [];
      for (let day = 1; day <= 5; day++) {
        created.push(await createOrderAt(`2026-11-0${day}T12:00:00Z`));
      }

      const page = await service.listForCustomer(CUSTOMER, {
        page: 2,
        limit: 2,
      });

      expect(page.items.map((order) => order.id)).toEqual([
        created[2].id,
        created[1].id,
      ]);
      expect(page).toMatchObject({
        page: 2,
        limit: 2,
        total: 5,
        totalPages: 3,
      });
    });

    it('renvoie une page vide au-delà de la dernière page', async () => {
      await createOrderAt('2026-11-01T12:00:00Z');

      const page = await service.listForCustomer(CUSTOMER, {
        page: 3,
        limit: 20,
      });

      expect(page).toEqual({
        items: [],
        page: 3,
        limit: 20,
        total: 1,
        totalPages: 1,
      });
    });

    it('filtre par statut', async () => {
      const cancelled = await createOrderAt('2026-11-01T12:00:00Z');
      await createOrderAt('2026-11-02T12:00:00Z');
      await service.cancelByCustomer(CUSTOMER, cancelled.id);

      const page = await service.listForCustomer(CUSTOMER, {
        page: 1,
        limit: 20,
        status: [OrderStatus.CANCELLED],
      });

      expect(page.items.map((order) => order.id)).toEqual([cancelled.id]);
      expect(page.total).toBe(1);
    });

    it('ne montre jamais les commandes d’un autre client', async () => {
      await createOrderAt('2026-11-01T12:00:00Z', OTHER_CUSTOMER);

      await expect(
        service.listForCustomer(CUSTOMER, { page: 1, limit: 20 }),
      ).resolves.toEqual({
        items: [],
        page: 1,
        limit: 20,
        total: 0,
        totalPages: 0,
      });
    });
  });

  describe('suivi par le restaurant', () => {
    const OTHER_RESTAURANT = '01a181e3-dd40-7f7a-b7c4-00000000ffff';
    const FRANCHISEE = {
      type: ActorType.FRANCHISEE,
      id: '01a181e3-dd43-7000-8000-000000000001',
    };
    const SYSTEM = { type: ActorType.SYSTEM, id: null };

    async function createPaidOrderAt(createdAt: string) {
      const order = await createOrderAt(createdAt);
      return service.changeStatus(order.id, OrderStatus.PAID, SYSTEM);
    }

    it('liste les commandes du restaurant, tous clients confondus', async () => {
      const mine = await createOrderAt('2026-11-01T12:00:00Z');
      const other = await createOrderAt('2026-11-02T12:00:00Z', OTHER_CUSTOMER);

      const page = await service.listForRestaurant(RESTAURANT.id, {
        page: 1,
        limit: 20,
      });

      expect(page.items.map((order) => order.id)).toEqual([other.id, mine.id]);
      expect(page.total).toBe(2);
    });

    it('filtre les commandes à préparer et en préparation', async () => {
      await createOrderAt('2026-11-01T12:00:00Z');
      const toPrepare = await createPaidOrderAt('2026-11-02T12:00:00Z');
      const inProgress = await createPaidOrderAt('2026-11-03T12:00:00Z');
      await service.updatePreparationStatus(
        RESTAURANT.id,
        inProgress.id,
        OrderStatus.PREPARING,
        FRANCHISEE,
      );

      const page = await service.listForRestaurant(RESTAURANT.id, {
        page: 1,
        limit: 20,
        status: [OrderStatus.PAID, OrderStatus.PREPARING],
      });

      expect(page.items.map((order) => [order.id, order.status])).toEqual([
        [inProgress.id, OrderStatus.PREPARING],
        [toPrepare.id, OrderStatus.PAID],
      ]);
    });

    it('ne montre pas les commandes d’un autre restaurant', async () => {
      const order = await createOrderAt('2026-11-01T12:00:00Z');

      await expect(
        service.listForRestaurant(OTHER_RESTAURANT, { page: 1, limit: 20 }),
      ).resolves.toMatchObject({ items: [], total: 0 });
      await expect(
        service.findForRestaurant(OTHER_RESTAURANT, order.id),
      ).rejects.toThrow(NotFoundException);
    });

    it('renvoie le détail d’une commande du restaurant', async () => {
      const order = await createOrderAt('2026-11-01T12:00:00Z');

      await expect(
        service.findForRestaurant(RESTAURANT.id, order.id),
      ).resolves.toMatchObject({ id: order.id, restaurantId: RESTAURANT.id });
    });

    it('fait avancer la préparation, datée et tracée au nom du franchisé', async () => {
      const order = await createPaidOrderAt('2026-11-01T12:00:00Z');

      const preparing = await service.updatePreparationStatus(
        RESTAURANT.id,
        order.id,
        OrderStatus.PREPARING,
        FRANCHISEE,
        { ipAddress: '203.0.113.9', userAgent: 'admin-web' },
      );
      const completed = await service.updatePreparationStatus(
        RESTAURANT.id,
        order.id,
        OrderStatus.COMPLETED,
        FRANCHISEE,
      );

      expect(preparing.status).toBe(OrderStatus.PREPARING);
      expect(preparing.preparingAt).toBeInstanceOf(Date);
      expect(completed.status).toBe(OrderStatus.COMPLETED);
      expect(completed.completedAt).toBeInstanceOf(Date);
      expect(
        auditLogs
          .all()
          .filter((log) => log.actorType === ActorType.FRANCHISEE)
          .map((log) => [log.after, log.actorId, log.ipAddress]),
      ).toEqual([
        [{ status: 'preparing' }, FRANCHISEE.id, '203.0.113.9'],
        [{ status: 'completed' }, FRANCHISEE.id, null],
      ]);
      expect(
        events.all().filter((event) => event.type === 'order.status_changed'),
      ).toHaveLength(3);
    });

    it('refuse de préparer une commande non payée', async () => {
      const order = await createOrderAt('2026-11-01T12:00:00Z');

      await expect(
        service.updatePreparationStatus(
          RESTAURANT.id,
          order.id,
          OrderStatus.PREPARING,
          FRANCHISEE,
        ),
      ).rejects.toThrow(UnprocessableEntityException);
    });

    it('refuse de modifier la commande d’un autre restaurant, sans la toucher', async () => {
      const order = await createPaidOrderAt('2026-11-01T12:00:00Z');

      await expect(
        service.updatePreparationStatus(
          OTHER_RESTAURANT,
          order.id,
          OrderStatus.PREPARING,
          FRANCHISEE,
        ),
      ).rejects.toThrow(NotFoundException);
      await expect(
        service.findForRestaurant(RESTAURANT.id, order.id),
      ).resolves.toMatchObject({ status: OrderStatus.PAID, preparingAt: null });
    });
  });

  describe('cycle de vie', () => {
    it('le client annule une commande non payée', async () => {
      const order = await createOrder();

      const cancelled = await service.cancelByCustomer(CUSTOMER, order.id);

      expect(cancelled.status).toBe(OrderStatus.CANCELLED);
      expect(cancelled.cancelledAt).toBeInstanceOf(Date);
      expect(cancelled.paidAt).toBeNull();
      expect(events.all().map((event) => event.type)).toEqual([
        'order.created',
        'order.status_changed',
      ]);
      expect(events.all()[1].payload).toMatchObject({
        orderId: order.id,
        from: OrderStatus.CREATED,
        to: OrderStatus.CANCELLED,
      });
    });

    it('refuse d’annuler deux fois la même commande', async () => {
      const order = await createOrder();
      await service.cancelByCustomer(CUSTOMER, order.id);

      await expect(
        service.cancelByCustomer(CUSTOMER, order.id),
      ).rejects.toThrow(UnprocessableEntityException);
    });

    it('le client ne peut plus annuler une commande payée', async () => {
      const order = await createOrder();
      await service.changeStatus(order.id, OrderStatus.PAID, {
        type: ActorType.SYSTEM,
        id: null,
      });

      await expect(
        service.cancelByCustomer(CUSTOMER, order.id),
      ).rejects.toThrow(ForbiddenException);
    });

    it('suit le cycle complet : créée → payée → en préparation → terminée', async () => {
      const order = await createOrder();
      const system = { type: ActorType.SYSTEM, id: null };

      const paid = await service.changeStatus(
        order.id,
        OrderStatus.PAID,
        system,
      );
      await service.changeStatus(order.id, OrderStatus.PREPARING, ADMIN);
      const completed = await service.changeStatus(
        order.id,
        OrderStatus.COMPLETED,
        ADMIN,
      );

      expect(completed.status).toBe(OrderStatus.COMPLETED);
      // Chaque étape est datée et la date d'une étape n'est plus modifiée ensuite
      expect(completed.paidAt).toEqual(paid.paidAt);
      expect(completed.submittedAt.getTime()).toBeLessThanOrEqual(
        completed.paidAt!.getTime(),
      );
      expect(completed.paidAt!.getTime()).toBeLessThanOrEqual(
        completed.preparingAt!.getTime(),
      );
      expect(completed.preparingAt!.getTime()).toBeLessThanOrEqual(
        completed.completedAt!.getTime(),
      );
      expect(completed.cancelledAt).toBeNull();
      // La date du changement est celle de l'événement publié
      expect(
        events.all().filter((event) => event.type === 'order.status_changed'),
      ).toMatchObject([
        { payload: { changedAt: completed.paidAt!.toISOString() } },
        { payload: { changedAt: completed.preparingAt!.toISOString() } },
        { payload: { changedAt: completed.completedAt!.toISOString() } },
      ]);
      expect(
        auditLogs
          .all()
          .filter((log) => log.action === 'order.status_changed')
          .map((log) => [log.before, log.after, log.actorType]),
      ).toEqual([
        [{ status: 'created' }, { status: 'paid' }, 'system'],
        [{ status: 'paid' }, { status: 'preparing' }, 'admin'],
        [{ status: 'preparing' }, { status: 'completed' }, 'admin'],
      ]);
    });

    it('refuse la préparation d’une commande non payée', async () => {
      const order = await createOrder();

      await expect(
        service.changeStatus(order.id, OrderStatus.PREPARING, ADMIN),
      ).rejects.toThrow(UnprocessableEntityException);
    });

    it('renvoie 404 pour une commande inexistante', async () => {
      await expect(
        service.changeStatus(
          '01a181f2-eeee-7000-8000-000000000000',
          OrderStatus.CANCELLED,
          ADMIN,
        ),
      ).rejects.toThrow(NotFoundException);
    });
  });
});
