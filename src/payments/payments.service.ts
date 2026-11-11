import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { IncomingHttpHeaders } from 'node:http';
import { ClientSession, Connection, Model } from 'mongoose';
import { RequestMeta } from '../common/request-meta.decorator';
import { uuidv7 } from '../common/uuid-v7';
import { OrderStatus } from '../orders/order-status';
import { Actor, OrdersService } from '../orders/orders.service';
import { ActorType } from '../orders/schemas/order-audit-log.schema';
import { OrderEvent } from '../orders/schemas/order-event.schema';
import { Order } from '../orders/schemas/order.schema';
import {
  PaymentResponseDto,
  PaymentSessionResponseDto,
} from './dto/payment-response.dto';
import { PaymentStatus, statusesLeadingTo } from './payment-status';
import {
  InvalidWebhookError,
  PAYMENT_PROVIDER,
  PaymentProvider,
  ProviderEvent,
} from './providers/payment-provider';
import { OrderPayment } from './schemas/order-payment.schema';

const SYSTEM: Actor = { type: ActorType.SYSTEM, id: null };
const NO_META: RequestMeta = { ipAddress: null, userAgent: null };

/** Événements de paiement publiés sur l'Event Bus (Reporting). */
export enum PaymentEventType {
  ACCEPTED = 'payment.accepted',
  REFUSED = 'payment.refused',
  REFUNDED = 'payment.refunded',
}

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    @InjectModel(OrderPayment.name)
    private readonly payments: Model<OrderPayment>,
    @InjectModel(OrderEvent.name) private readonly events: Model<OrderEvent>,
    @InjectConnection() private readonly connection: Connection,
    @Inject(PAYMENT_PROVIDER) private readonly provider: PaymentProvider,
    private readonly orders: OrdersService,
  ) {}

  /**
   * Démarre (ou reprend) le paiement en ligne d'une commande `created`.
   * Renvoie le secret client à utiliser avec le SDK du prestataire : la carte est saisie
   * chez le prestataire, jamais chez Good Food.
   */
  async startPayment(
    customerId: string,
    orderId: string,
  ): Promise<PaymentSessionResponseDto> {
    const order = await this.findCustomerOrder(customerId, orderId);
    if (order.status !== OrderStatus.CREATED) {
      throw order.status === OrderStatus.CANCELLED
        ? new UnprocessableEntityException('Commande annulée')
        : new ConflictException('Commande déjà payée');
    }

    // Paiement en cours : on le reprend plutôt que d'en créer un second
    const pending = await this.payments
      .findOne({
        orderId,
        provider: this.provider.name,
        status: PaymentStatus.PENDING,
      })
      .lean<OrderPayment>()
      .exec();
    if (pending?.authorizationId) {
      const clientSecret = await this.callProvider(() =>
        this.provider.getClientSecret(pending.authorizationId!),
      );
      return { ...PaymentResponseDto.fromSchema(pending), clientSecret };
    }

    if (order.grandTotalCents === 0) {
      return this.acceptFreeOrder(order);
    }

    const paymentId = uuidv7();
    const providerPayment = await this.callProvider(() =>
      this.provider.createPayment({
        paymentId,
        orderId,
        orderNumber: order.orderNumber,
        amountCents: order.grandTotalCents,
        currency: order.currency,
      }),
    );
    const payment = await this.payments.create({
      _id: paymentId,
      orderId,
      customerId,
      provider: this.provider.name,
      status: PaymentStatus.PENDING,
      amountCents: order.grandTotalCents,
      currency: order.currency,
      authorizationId: providerPayment.providerPaymentId,
    });

    return {
      ...PaymentResponseDto.fromSchema(payment.toObject()),
      clientSecret: providerPayment.clientSecret,
    };
  }

  /** Suivi des paiements d'une commande du client, du plus ancien au plus récent. */
  async listForCustomer(
    customerId: string,
    orderId: string,
  ): Promise<PaymentResponseDto[]> {
    await this.findCustomerOrder(customerId, orderId);
    const payments = await this.payments
      .find({ orderId })
      .sort({ createdAt: 1 })
      .lean<OrderPayment[]>()
      .exec();
    return payments.map((payment) => PaymentResponseDto.fromSchema(payment));
  }

  /**
   * Notification du prestataire (webhook). Seule source de vérité sur le résultat d'un
   * paiement : la commande ne passe à `paid` qu'ici, une fois le paiement accepté.
   * Idempotent : une notification reçue deux fois ne change rien la seconde fois.
   */
  async handleWebhook(
    rawBody: Buffer | undefined,
    headers: IncomingHttpHeaders,
  ): Promise<void> {
    if (!rawBody) {
      throw new BadRequestException('Corps de requête absent');
    }
    let event: ProviderEvent;
    try {
      event = this.provider.parseWebhook(rawBody, headers);
    } catch (error) {
      if (error instanceof InvalidWebhookError) {
        this.logger.warn(`Webhook refusé : ${error.message}`);
        throw new BadRequestException('Webhook invalide');
      }
      throw error;
    }

    switch (event.kind) {
      case 'payment_succeeded':
        return this.onPaymentSucceeded(event.providerPaymentId);
      case 'payment_failed':
        return this.onPaymentFailed(event.providerPaymentId, event.reason);
      case 'refund_succeeded':
        return this.onRefundSucceeded(event.providerPaymentId);
      case 'ignored':
        this.logger.debug(`Webhook ignoré : ${event.type} (${event.eventId})`);
    }
  }

  /**
   * Remboursement d'une commande payée par un administrateur. La commande est annulée
   * si elle n'est pas terminée.
   */
  async refundOrder(
    orderId: string,
    actor: Actor,
    meta: RequestMeta = NO_META,
  ): Promise<PaymentResponseDto> {
    const order = await this.orders.findById(orderId);
    if (!order) {
      throw new NotFoundException(`Commande introuvable : ${orderId}`);
    }
    const payment = await this.payments
      .findOne({ orderId, status: PaymentStatus.ACCEPTED })
      .lean<OrderPayment>()
      .exec();
    if (!payment) {
      throw new UnprocessableEntityException(
        'Aucun paiement accepté à rembourser pour cette commande',
      );
    }

    const refunded = await this.refundPayment(payment);
    if ([OrderStatus.PAID, OrderStatus.PREPARING].includes(order.status)) {
      await this.orders.changeStatus(
        orderId,
        OrderStatus.CANCELLED,
        actor,
        meta,
      );
    }
    return PaymentResponseDto.fromSchema(refunded);
  }

  private async onPaymentSucceeded(providerPaymentId: string): Promise<void> {
    const payment = await this.findByAuthorization(providerPaymentId);
    if (!payment) return;
    if (
      payment.status === PaymentStatus.ACCEPTED ||
      payment.status === PaymentStatus.REFUNDED
    ) {
      return;
    }

    const at = new Date();
    const order = await this.connection.transaction(async (session) => {
      const accepted = await this.transition(
        payment._id,
        PaymentStatus.ACCEPTED,
        { acceptedAt: at, failureReason: null },
        session,
      );
      if (!accepted) return null;
      await this.recordEvent(session, accepted, PaymentEventType.ACCEPTED, at);

      const current = await this.orders.findById(payment.orderId, session);
      if (current?.status === OrderStatus.CREATED) {
        // Commande validée uniquement une fois le paiement accepté
        await this.orders.changeStatus(
          payment.orderId,
          OrderStatus.PAID,
          SYSTEM,
          NO_META,
          session,
        );
      }
      return current;
    });

    // Paiement abouti sur une commande annulée entre-temps (ou déjà payée par un autre
    // paiement) : le client est remboursé automatiquement
    if (order && order.status !== OrderStatus.CREATED) {
      this.logger.warn(
        `Paiement ${payment._id} accepté sur une commande ${order.status} : remboursement automatique`,
      );
      const accepted = await this.payments
        .findById(payment._id)
        .lean<OrderPayment>()
        .exec();
      await this.refundPayment(accepted!);
    }
  }

  private async onPaymentFailed(
    providerPaymentId: string,
    reason: string | null,
  ): Promise<void> {
    const payment = await this.findByAuthorization(providerPaymentId);
    if (payment?.status !== PaymentStatus.PENDING) return;

    const at = new Date();
    await this.connection.transaction(async (session) => {
      const refused = await this.transition(
        payment._id,
        PaymentStatus.REFUSED,
        { refusedAt: at, failureReason: reason },
        session,
      );
      if (refused) {
        await this.recordEvent(session, refused, PaymentEventType.REFUSED, at);
      }
    });
  }

  private async onRefundSucceeded(providerPaymentId: string): Promise<void> {
    const payment = await this.findByAuthorization(providerPaymentId);
    if (payment?.status !== PaymentStatus.ACCEPTED) return;
    await this.markRefunded(payment._id, payment.refundId);
  }

  private async refundPayment(payment: OrderPayment): Promise<OrderPayment> {
    if (payment.provider === 'none') {
      return (await this.markRefunded(payment._id, null)) ?? payment;
    }
    const refund = await this.callProvider(() =>
      this.provider.refund({
        providerPaymentId: payment.authorizationId!,
        amountCents: payment.amountCents,
        idempotencyKey: `refund-${payment._id}`,
      }),
    );

    if (!refund.succeeded) {
      // Remboursement en cours chez le prestataire : confirmé plus tard par webhook
      const updated = await this.payments
        .findOneAndUpdate(
          { _id: payment._id },
          { $set: { refundId: refund.refundId } },
          { returnDocument: 'after' },
        )
        .lean<OrderPayment>()
        .exec();
      return updated ?? payment;
    }
    return (await this.markRefunded(payment._id, refund.refundId)) ?? payment;
  }

  private async markRefunded(
    paymentId: string,
    refundId: string | null,
  ): Promise<OrderPayment | null> {
    const at = new Date();
    return this.connection.transaction(async (session) => {
      const refunded = await this.transition(
        paymentId,
        PaymentStatus.REFUNDED,
        { refundedAt: at, refundId },
        session,
      );
      if (refunded) {
        await this.recordEvent(
          session,
          refunded,
          PaymentEventType.REFUNDED,
          at,
        );
      }
      return refunded;
    });
  }

  /** Commande à 0 € (promotions) : rien à payer, elle est validée immédiatement. */
  private async acceptFreeOrder(
    order: Order,
  ): Promise<PaymentSessionResponseDto> {
    const at = new Date();
    const payment = await this.connection.transaction(async (session) => {
      const [created] = await this.payments.create(
        [
          {
            orderId: order._id,
            customerId: order.customerId,
            provider: 'none',
            status: PaymentStatus.ACCEPTED,
            amountCents: 0,
            currency: order.currency,
            acceptedAt: at,
          },
        ],
        { session },
      );
      const snapshot = created.toObject() as OrderPayment;
      await this.recordEvent(session, snapshot, PaymentEventType.ACCEPTED, at);
      await this.orders.changeStatus(
        order._id,
        OrderStatus.PAID,
        SYSTEM,
        NO_META,
        session,
      );
      return snapshot;
    });
    return { ...PaymentResponseDto.fromSchema(payment), clientSecret: null };
  }

  /** Change le statut seulement depuis un statut qui y mène (protège des webhooks concurrents). */
  private transition(
    paymentId: string,
    to: PaymentStatus,
    fields: Partial<OrderPayment>,
    session: ClientSession,
  ): Promise<OrderPayment | null> {
    return this.payments
      .findOneAndUpdate(
        { _id: paymentId, status: { $in: statusesLeadingTo(to) } },
        { $set: { status: to, ...fields } },
        { returnDocument: 'after', session },
      )
      .lean<OrderPayment>()
      .exec();
  }

  private async recordEvent(
    session: ClientSession,
    payment: OrderPayment,
    type: PaymentEventType,
    occurredAt: Date,
  ): Promise<void> {
    await this.events.create(
      [
        {
          orderId: payment.orderId,
          type,
          occurredAt,
          payload: {
            paymentId: payment._id,
            orderId: payment.orderId,
            provider: payment.provider,
            status: payment.status,
            amountCents: payment.amountCents,
            currency: payment.currency,
            failureReason: payment.failureReason,
            occurredAt: occurredAt.toISOString(),
          },
        },
      ],
      { session },
    );
  }

  private findByAuthorization(
    providerPaymentId: string,
  ): Promise<OrderPayment | null> {
    return this.payments
      .findOne({
        provider: this.provider.name,
        authorizationId: providerPaymentId,
      })
      .lean<OrderPayment>()
      .exec()
      .then((payment) => {
        if (!payment) {
          this.logger.warn(
            `Webhook pour un paiement inconnu : ${providerPaymentId}`,
          );
        }
        return payment;
      });
  }

  private async findCustomerOrder(
    customerId: string,
    orderId: string,
  ): Promise<Order> {
    const order = await this.orders.findById(orderId);
    if (!order || order.customerId !== customerId) {
      throw new NotFoundException(`Commande introuvable : ${orderId}`);
    }
    return order;
  }

  private async callProvider<T>(call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } catch (error) {
      this.logger.error(
        `Prestataire de paiement ${this.provider.name} en erreur : ${(error as Error).message}`,
      );
      throw new ServiceUnavailableException(
        'Prestataire de paiement indisponible',
      );
    }
  }
}
