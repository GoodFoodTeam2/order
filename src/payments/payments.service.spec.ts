import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Connection } from 'mongoose';
import { createInMemoryModel } from '../../test/utils/in-memory-model';
import {
  CHECKOUT,
  createOrderTestingContext,
} from '../../test/utils/order-testing';
import { OrderStatus } from '../orders/order-status';
import { ActorType } from '../orders/schemas/order-audit-log.schema';
import { PromotionType } from '../promotions/promotion-type.enum';
import { PaymentStatus } from './payment-status';
import { PaymentsService } from './payments.service';
import {
  FAKE_SIGNATURE_HEADER,
  FakePaymentProvider,
  FakeWebhookType,
  signFakeWebhook,
} from './providers/fake-payment.provider';
import {
  OrderPayment,
  OrderPaymentSchema,
} from './schemas/order-payment.schema';

const CUSTOMER = '01a181e3-dd40-7f7a-b7c4-3a8f6a2b5b04';
const OTHER_CUSTOMER = '01a181e3-dd41-7a24-b712-d0d74a73fa8a';
const ADMIN = {
  type: ActorType.ADMIN,
  id: '01a181e3-dd42-7000-8000-000000000001',
};
const SECRET = 'test-webhook-secret';

describe('PaymentsService', () => {
  let context: ReturnType<typeof createOrderTestingContext>;
  let provider: FakePaymentProvider;
  let payments: { all: () => Record<string, unknown>[] };
  let service: PaymentsService;

  beforeEach(() => {
    context = createOrderTestingContext();
    provider = new FakePaymentProvider(SECRET);
    const paymentStore = createInMemoryModel<OrderPayment>(
      OrderPayment.name,
      OrderPaymentSchema,
    );
    payments = paymentStore;
    service = new PaymentsService(
      paymentStore.model,
      context.events.model,
      context.connection as unknown as Connection,
      provider,
      context.ordersService,
    );
  });

  afterEach(() => jest.restoreAllMocks());

  /** Notification signée du prestataire simulé, telle que reçue par le webhook. */
  function notify(
    type: FakeWebhookType,
    providerPaymentId: string,
    reason?: string,
  ) {
    const body = JSON.stringify({
      id: `evt_${Math.random()}`,
      type,
      providerPaymentId,
      reason,
    });
    return service.handleWebhook(Buffer.from(body), {
      [FAKE_SIGNATURE_HEADER]: signFakeWebhook(body, SECRET),
    });
  }

  const orderStatus = async (orderId: string) =>
    (await context.ordersService.findById(orderId))!.status;

  const authorizationOf = (paymentId: string) =>
    payments.all().find((payment) => payment._id === paymentId)!
      .authorizationId as string;

  const eventTypes = () => context.events.all().map((event) => event.type);

  describe('paiement en ligne', () => {
    it('crée un paiement en attente du montant de la commande', async () => {
      const order = await context.placeOrder(CUSTOMER);

      const payment = await service.startPayment(CUSTOMER, order.id);

      expect(payment).toMatchObject({
        orderId: order.id,
        provider: 'fake',
        status: PaymentStatus.PENDING,
        amountCents: 3630,
        currency: 'EUR',
      });
      expect(payment.clientSecret).toMatch(/^fake_pi_.+_secret_/);
      // Le paiement n'est pas encore accepté : la commande n'est pas validée
      await expect(orderStatus(order.id)).resolves.toBe(OrderStatus.CREATED);
    });

    it('ne stocke aucune donnée de carte ni le secret client (ENF-05)', async () => {
      const order = await context.placeOrder(CUSTOMER);
      await service.startPayment(CUSTOMER, order.id);

      const [stored] = payments.all();
      expect(
        Object.keys(stored)
          .filter((key) => key !== '__v')
          .sort(),
      ).toEqual(
        [
          '_id',
          'acceptedAt',
          'amountCents',
          'authorizationId',
          'createdAt',
          'currency',
          'customerId',
          'failureReason',
          'orderId',
          'provider',
          'refundId',
          'refundedAt',
          'refusedAt',
          'status',
          'updatedAt',
        ].sort(),
      );
      expect(JSON.stringify(stored)).not.toMatch(/secret/);
    });

    it('reprend le paiement en attente au lieu d’en créer un second', async () => {
      const order = await context.placeOrder(CUSTOMER);
      const first = await service.startPayment(CUSTOMER, order.id);

      const second = await service.startPayment(CUSTOMER, order.id);

      expect(second.id).toBe(first.id);
      expect(second.clientSecret).toEqual(expect.any(String));
      expect(payments.all()).toHaveLength(1);
    });

    it('refuse de payer la commande d’un autre client', async () => {
      const order = await context.placeOrder(CUSTOMER);

      await expect(
        service.startPayment(OTHER_CUSTOMER, order.id),
      ).rejects.toThrow(NotFoundException);
    });

    it('refuse de payer une commande annulée', async () => {
      const order = await context.placeOrder(CUSTOMER);
      await context.ordersService.cancelByCustomer(CUSTOMER, order.id);

      await expect(service.startPayment(CUSTOMER, order.id)).rejects.toThrow(
        UnprocessableEntityException,
      );
    });

    it('renvoie 503 si le prestataire est indisponible, sans créer de paiement', async () => {
      const order = await context.placeOrder(CUSTOMER);
      jest
        .spyOn(provider, 'createPayment')
        .mockRejectedValue(new Error('timeout'));

      await expect(service.startPayment(CUSTOMER, order.id)).rejects.toThrow(
        ServiceUnavailableException,
      );
      expect(payments.all()).toHaveLength(0);
    });

    it('valide immédiatement une commande à 0 € (promotions)', async () => {
      await context.promotions.model.create({
        code: 'OFFERT',
        label: 'Commande offerte',
        type: PromotionType.PERCENTAGE,
        value: 100,
        startsAt: new Date('2026-01-01'),
      });
      await context.promotions.model.create({
        code: null,
        label: 'Livraison offerte',
        type: PromotionType.FREE_DELIVERY,
        startsAt: new Date('2026-01-01'),
      });
      const order = await context.placeOrder(CUSTOMER, {
        ...CHECKOUT,
        promotionCode: 'OFFERT',
      });
      expect(order.grandTotalCents).toBe(0);

      const payment = await service.startPayment(CUSTOMER, order.id);

      expect(payment).toMatchObject({
        provider: 'none',
        status: PaymentStatus.ACCEPTED,
        clientSecret: null,
      });
      await expect(orderStatus(order.id)).resolves.toBe(OrderStatus.PAID);
    });
  });

  describe('suivi par webhook', () => {
    it('paiement accepté : la commande est validée (payée) et les événements enregistrés', async () => {
      const order = await context.placeOrder(CUSTOMER);
      const payment = await service.startPayment(CUSTOMER, order.id);

      await notify('payment.succeeded', authorizationOf(payment.id));

      const [tracked] = await service.listForCustomer(CUSTOMER, order.id);
      expect(tracked).toMatchObject({ status: PaymentStatus.ACCEPTED });
      expect(tracked.acceptedAt).toBeInstanceOf(Date);
      await expect(orderStatus(order.id)).resolves.toBe(OrderStatus.PAID);
      expect(eventTypes()).toEqual([
        'order.created',
        'payment.accepted',
        'order.status_changed',
      ]);
    });

    it('est idempotent : une notification reçue deux fois ne change rien', async () => {
      const order = await context.placeOrder(CUSTOMER);
      const payment = await service.startPayment(CUSTOMER, order.id);
      const authorizationId = authorizationOf(payment.id);

      await notify('payment.succeeded', authorizationId);
      await notify('payment.succeeded', authorizationId);

      expect(eventTypes()).toHaveLength(3);
    });

    it('paiement refusé : la commande reste en attente, le client peut réessayer', async () => {
      const order = await context.placeOrder(CUSTOMER);
      const first = await service.startPayment(CUSTOMER, order.id);

      await notify(
        'payment.failed',
        authorizationOf(first.id),
        'Fonds insuffisants',
      );

      const [refused] = await service.listForCustomer(CUSTOMER, order.id);
      expect(refused).toMatchObject({
        status: PaymentStatus.REFUSED,
        failureReason: 'Fonds insuffisants',
      });
      await expect(orderStatus(order.id)).resolves.toBe(OrderStatus.CREATED);

      const retry = await service.startPayment(CUSTOMER, order.id);
      expect(retry.id).not.toBe(first.id);
      await notify('payment.succeeded', authorizationOf(retry.id));

      await expect(orderStatus(order.id)).resolves.toBe(OrderStatus.PAID);
      expect(
        (await service.listForCustomer(CUSTOMER, order.id)).map(
          (payment) => payment.status,
        ),
      ).toEqual([PaymentStatus.REFUSED, PaymentStatus.ACCEPTED]);
    });

    it('accepte un paiement réessayé avec une autre carte après un refus', async () => {
      const order = await context.placeOrder(CUSTOMER);
      const payment = await service.startPayment(CUSTOMER, order.id);
      const authorizationId = authorizationOf(payment.id);

      await notify('payment.failed', authorizationId);
      await notify('payment.succeeded', authorizationId);

      await expect(orderStatus(order.id)).resolves.toBe(OrderStatus.PAID);
    });

    it('refuse une notification mal signée', async () => {
      const body = JSON.stringify({
        id: 'evt',
        type: 'payment.succeeded',
        providerPaymentId: 'fake_pi_x',
      });

      await expect(
        service.handleWebhook(Buffer.from(body), {
          [FAKE_SIGNATURE_HEADER]: signFakeWebhook(body, 'autre-secret'),
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('ignore une notification pour un paiement inconnu', async () => {
      await expect(
        notify('payment.succeeded', 'fake_pi_inconnu'),
      ).resolves.toBeUndefined();
    });

    it('rembourse automatiquement un paiement abouti sur une commande annulée entre-temps', async () => {
      const order = await context.placeOrder(CUSTOMER);
      const payment = await service.startPayment(CUSTOMER, order.id);
      await context.ordersService.cancelByCustomer(CUSTOMER, order.id);

      await notify('payment.succeeded', authorizationOf(payment.id));

      const [refunded] = await service.listForCustomer(CUSTOMER, order.id);
      expect(refunded.status).toBe(PaymentStatus.REFUNDED);
      await expect(orderStatus(order.id)).resolves.toBe(OrderStatus.CANCELLED);
    });
  });

  describe('remboursement', () => {
    async function paidOrder() {
      const order = await context.placeOrder(CUSTOMER);
      const payment = await service.startPayment(CUSTOMER, order.id);
      await notify('payment.succeeded', authorizationOf(payment.id));
      return order;
    }

    it('rembourse et annule une commande payée', async () => {
      const order = await paidOrder();

      const refunded = await service.refundOrder(order.id, ADMIN);

      expect(refunded.status).toBe(PaymentStatus.REFUNDED);
      expect(refunded.refundedAt).toBeInstanceOf(Date);
      await expect(orderStatus(order.id)).resolves.toBe(OrderStatus.CANCELLED);
      expect(eventTypes()).toContain('payment.refunded');
    });

    it('attend la confirmation du prestataire pour un remboursement différé', async () => {
      const order = await paidOrder();
      jest
        .spyOn(provider, 'refund')
        .mockResolvedValue({ refundId: 're_1', succeeded: false });

      const pending = await service.refundOrder(order.id, ADMIN);
      expect(pending.status).toBe(PaymentStatus.ACCEPTED);

      await notify('refund.succeeded', authorizationOf(pending.id));
      const [refunded] = await service.listForCustomer(CUSTOMER, order.id);
      expect(refunded.status).toBe(PaymentStatus.REFUNDED);
    });

    it('refuse de rembourser une commande sans paiement accepté', async () => {
      const order = await context.placeOrder(CUSTOMER);

      await expect(service.refundOrder(order.id, ADMIN)).rejects.toThrow(
        UnprocessableEntityException,
      );
    });

    it('interdit d’annuler une commande payée sans la rembourser', async () => {
      const order = await paidOrder();

      await expect(
        context.ordersService.assertCancellableWithoutRefund(order.id),
      ).rejects.toThrow(ConflictException);
    });

    it('refuse de payer une commande déjà payée', async () => {
      const order = await paidOrder();

      await expect(service.startPayment(CUSTOMER, order.id)).rejects.toThrow(
        ConflictException,
      );
    });
  });
});
