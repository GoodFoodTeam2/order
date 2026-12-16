import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model } from 'mongoose';
import {
  resolveChoices,
  SelectedChoice,
  unitPriceCents,
} from '../carts/cart-pricing';
import { CartsService } from '../carts/carts.service';
import { Cart } from '../carts/schemas/cart.schema';
import { CatalogueClient } from '../catalogue/catalogue.client';
import { CatalogueRestaurant } from '../catalogue/catalogue.types';
import { RequestMeta } from '../common/request-meta.decorator';
import { PromotionsService } from '../promotions/promotions.service';
import { AddressDto, CreateOrderDto } from './dto/create-order.dto';
import { ListOrdersQueryDto } from './dto/list-orders-query.dto';
import { OrderPageResponseDto } from './dto/order-page-response.dto';
import { OrderResponseDto } from './dto/order-response.dto';
import { UpdatePreparationStatusDto } from './dto/update-preparation-status.dto';
import {
  OrderEventType,
  orderCreatedPayload,
  orderStatusChangedPayload,
} from './order-events';
import { requestedDeliveryAtError } from './delivery-slot';
import { generateOrderNumber } from './order-number';
import { computeOrderTotals } from './order-pricing';
import {
  assertTransition,
  OrderStatus,
  STATUS_DATE_FIELDS,
} from './order-status';
import { ActorType, OrderAuditLog } from './schemas/order-audit-log.schema';
import { OrderEvent } from './schemas/order-event.schema';
import { Address, Order, OrderItem } from './schemas/order.schema';

export interface Actor {
  type: ActorType;
  id: string | null;
}

const NO_META: RequestMeta = { ipAddress: null, userAgent: null };

@Injectable()
export class OrdersService {
  constructor(
    @InjectModel(Order.name) private readonly orders: Model<Order>,
    @InjectModel(OrderEvent.name) private readonly events: Model<OrderEvent>,
    @InjectModel(OrderAuditLog.name)
    private readonly auditLogs: Model<OrderAuditLog>,
    @InjectConnection() private readonly connection: Connection,
    private readonly carts: CartsService,
    private readonly catalogue: CatalogueClient,
    private readonly promotions: PromotionsService,
  ) {}

  /**
   * Valide le panier du client et crée la commande (statut `created`, en attente de paiement).
   *
   * Les prix et la disponibilité sont vérifiés une dernière fois dans le Catalogue, les
   * promotions appliquées et le total calculé côté serveur. La commande, son événement
   * `order.created` (outbox) et l'audit sont enregistrés dans une même transaction,
   * qui vide aussi le panier.
   */
  async createFromCart(
    customerId: string,
    dto: CreateOrderDto,
    meta: RequestMeta = NO_META,
  ): Promise<OrderResponseDto> {
    const cart = await this.carts.findForCheckout(customerId);
    if (!cart?.restaurant || cart.items.length === 0) {
      throw new UnprocessableEntityException('Le panier est vide');
    }

    const now = new Date();
    const requestedDeliveryAt = this.requestedDeliveryAt(dto, now);

    const restaurant = await this.catalogue.getRestaurant(cart.restaurant.id);
    if (!restaurant) {
      throw new UnprocessableEntityException(
        `Le restaurant « ${cart.restaurant.name} » ne prend plus de commandes`,
      );
    }

    const items = await this.priceItems(cart);
    const itemsTotalCents = items.reduce(
      (total, item) => total + item.lineTotalCents,
      0,
    );
    if (itemsTotalCents < restaurant.minimumOrderCents) {
      throw new UnprocessableEntityException(
        `Montant minimal de commande non atteint : ${restaurant.minimumOrderCents} centimes`,
      );
    }

    const applied = await this.promotions.resolve(
      {
        restaurantId: restaurant.id,
        itemsTotalCents,
        shippingTotalCents: restaurant.deliveryFeeCents,
        at: now,
      },
      dto.promotionCode,
    );
    const totals = computeOrderTotals({
      lines: items,
      shippingTotalCents: restaurant.deliveryFeeCents,
      discounts: applied,
    });

    const shippingAddress = toAddress(dto.shippingAddress);
    const order = new this.orders({
      orderNumber: generateOrderNumber(now),
      customerId,
      restaurantId: restaurant.id,
      restaurantName: restaurant.name,
      status: OrderStatus.CREATED,
      submittedAt: now,
      requestedDeliveryAt,
      currency: currencyOf(restaurant),
      ...totals,
      customerSnapshot: { id: customerId, ...dto.customer },
      shippingAddress,
      billingAddress: dto.billingAddress
        ? toAddress(dto.billingAddress)
        : shippingAddress,
      items,
      promotions: applied,
      notes: dto.note?.trim() ? [dto.note.trim()] : [],
    });
    await order.validate();

    const created = await this.connection.transaction(async (session) => {
      const [saved] = await this.orders.create([order], { session });
      const snapshot = saved.toObject() as Order;
      await this.recordEvent(
        session,
        snapshot._id,
        OrderEventType.CREATED,
        orderCreatedPayload(snapshot),
        now,
      );
      await this.audit(session, {
        orderId: snapshot._id,
        action: OrderEventType.CREATED,
        actor: { type: ActorType.CUSTOMER, id: customerId },
        before: null,
        after: {
          status: snapshot.status,
          grandTotalCents: snapshot.grandTotalCents,
        },
        meta,
      });
      await this.carts.clearAfterCheckout(customerId, cart.__v, session);
      return snapshot;
    });

    return OrderResponseDto.fromSchema(created);
  }

  /** Heure de livraison demandée, vérifiée ; `null` : dès que possible. */
  private requestedDeliveryAt(dto: CreateOrderDto, now: Date): Date | null {
    if (!dto.requestedDeliveryAt) {
      return null;
    }
    const requestedAt = new Date(dto.requestedDeliveryAt);
    const error = requestedDeliveryAtError(requestedAt, now);
    if (error) {
      throw new UnprocessableEntityException(error);
    }
    return requestedAt;
  }

  /** Commande du client ; 404 si elle n'existe pas ou appartient à un autre client. */
  async findForCustomer(
    customerId: string,
    orderId: string,
  ): Promise<OrderResponseDto> {
    const order = await this.orders
      .findOne({ _id: orderId, customerId })
      .lean<Order>()
      .exec();
    if (!order) {
      throw new NotFoundException(`Commande introuvable : ${orderId}`);
    }
    return OrderResponseDto.fromSchema(order);
  }

  /** Historique paginé des commandes du client, les plus récentes d'abord. */
  listForCustomer(
    customerId: string,
    query: ListOrdersQueryDto,
  ): Promise<OrderPageResponseDto> {
    return this.listPage({ customerId }, query);
  }

  /** Commandes d'un restaurant (suivi par le franchisé), les plus récentes d'abord. */
  listForRestaurant(
    restaurantId: string,
    query: ListOrdersQueryDto,
  ): Promise<OrderPageResponseDto> {
    return this.listPage({ restaurantId }, query);
  }

  /** Commande d'un restaurant ; 404 si elle n'existe pas ou appartient à un autre restaurant. */
  async findForRestaurant(
    restaurantId: string,
    orderId: string,
  ): Promise<OrderResponseDto> {
    const order = await this.orders
      .findOne({ _id: orderId, restaurantId })
      .lean<Order>()
      .exec();
    if (!order) {
      throw new NotFoundException(`Commande introuvable : ${orderId}`);
    }
    return OrderResponseDto.fromSchema(order);
  }

  /**
   * Avancement de la préparation par le restaurant (`preparing`, puis `completed`),
   * selon le cycle de vie : seule une commande payée est prise en charge.
   */
  async updatePreparationStatus(
    restaurantId: string,
    orderId: string,
    status: UpdatePreparationStatusDto['status'],
    actor: Actor,
    meta: RequestMeta = NO_META,
  ): Promise<OrderResponseDto> {
    // Le restaurant d'une commande ne change jamais : le contrôle préalable suffit
    const belongsToRestaurant = await this.orders
      .exists({ _id: orderId, restaurantId })
      .exec();
    if (!belongsToRestaurant) {
      throw new NotFoundException(`Commande introuvable : ${orderId}`);
    }
    return this.changeStatus(orderId, status, actor, meta);
  }

  /** Commande brute (usage interne : paiement). */
  findById(orderId: string, session?: ClientSession): Promise<Order | null> {
    return this.orders
      .findOne({ _id: orderId })
      .session(session ?? null)
      .lean<Order>()
      .exec();
  }

  /**
   * Une commande payée ne s'annule pas sans rembourser le client : le back-office doit
   * passer par le remboursement, qui annule la commande.
   */
  async assertCancellableWithoutRefund(orderId: string): Promise<void> {
    const order = await this.findById(orderId);
    if (
      order &&
      [OrderStatus.PAID, OrderStatus.PREPARING].includes(order.status)
    ) {
      throw new ConflictException(
        'Commande payée : utiliser le remboursement (POST /v1/back-office/orders/:orderId/refund), qui annule la commande',
      );
    }
  }

  /** Le client ne peut annuler sa commande que tant qu'elle n'est pas payée. */
  async cancelByCustomer(
    customerId: string,
    orderId: string,
    meta: RequestMeta = NO_META,
  ): Promise<OrderResponseDto> {
    const order = await this.orders
      .findOne({ _id: orderId, customerId })
      .lean<Order>()
      .exec();
    if (!order) {
      throw new NotFoundException(`Commande introuvable : ${orderId}`);
    }
    // Commande déjà terminée ou annulée : transition impossible (422)
    assertTransition(order.status, OrderStatus.CANCELLED);
    if (order.status !== OrderStatus.CREATED) {
      throw new ForbiddenException(
        'Une commande payée ne peut plus être annulée par le client',
      );
    }
    return this.changeStatus(
      orderId,
      OrderStatus.CANCELLED,
      { type: ActorType.CUSTOMER, id: customerId },
      meta,
    );
  }

  /**
   * Fait évoluer le statut d'une commande selon le cycle de vie autorisé, publie
   * `order.status_changed` (outbox) et trace le changement, dans une même transaction.
   * Une session peut être fournie pour inclure le changement dans une transaction existante.
   */
  async changeStatus(
    orderId: string,
    to: OrderStatus,
    actor: Actor,
    meta: RequestMeta = NO_META,
    session?: ClientSession,
  ): Promise<OrderResponseDto> {
    const run = async (activeSession: ClientSession) => {
      const current = await this.orders
        .findOne({ _id: orderId })
        .session(activeSession)
        .lean<Order>()
        .exec();
      if (!current) {
        throw new NotFoundException(`Commande introuvable : ${orderId}`);
      }
      assertTransition(current.status, to);

      const changedAt = new Date();
      // Le filtre sur le statut courant protège des changements concurrents
      const updated = await this.orders
        .findOneAndUpdate(
          { _id: orderId, status: current.status },
          {
            $set: {
              status: to,
              ...(to !== OrderStatus.CREATED && {
                [STATUS_DATE_FIELDS[to]]: changedAt,
              }),
            },
          },
          { returnDocument: 'after', session: activeSession },
        )
        .lean<Order>()
        .exec();
      if (!updated) {
        throw new ConflictException(
          'La commande a été modifiée entre-temps, veuillez réessayer',
        );
      }

      await this.recordEvent(
        activeSession,
        orderId,
        OrderEventType.STATUS_CHANGED,
        orderStatusChangedPayload(updated, current.status, to, changedAt),
        changedAt,
      );
      await this.audit(activeSession, {
        orderId,
        action: OrderEventType.STATUS_CHANGED,
        actor,
        before: { status: current.status },
        after: { status: to },
        meta,
      });
      return OrderResponseDto.fromSchema(updated);
    };

    return session
      ? run(session)
      : this.connection.transaction((newSession) => run(newSession));
  }

  /** Répercute la remise au client, à la date de la Livraison, une seule fois. */
  async markDelivered(
    orderId: string,
    restaurantId: string,
    customerId: string,
    changedAt: Date,
  ): Promise<void> {
    await this.connection.transaction(async (session) => {
      const { modifiedCount } = await this.orders.updateOne(
        {
          _id: orderId,
          restaurantId,
          customerId,
          status: OrderStatus.COMPLETED,
        },
        { $set: { status: OrderStatus.DELIVERED, deliveredAt: changedAt } },
        { session },
      );
      if (modifiedCount === 0) return;
      await this.audit(session, {
        orderId,
        action: 'delivery.status_changed',
        actor: { type: ActorType.SYSTEM, id: null },
        before: { status: OrderStatus.COMPLETED },
        after: { status: OrderStatus.DELIVERED },
        meta: NO_META,
      });
    });
  }

  /**
   * Page de commandes, des plus récentes aux plus anciennes. L'identifiant (UUID v7)
   * départage les commandes créées à la même milliseconde : l'ordre reste stable d'une page à l'autre.
   */
  private async listPage(
    scope: { customerId: string } | { restaurantId: string },
    { page, limit, status }: ListOrdersQueryDto,
  ): Promise<OrderPageResponseDto> {
    const filter = {
      ...scope,
      ...(status?.length && { status: { $in: status } }),
    };
    const [orders, total] = await Promise.all([
      this.orders
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean<Order[]>()
        .exec(),
      this.orders.countDocuments(filter).exec(),
    ]);
    return OrderPageResponseDto.of(orders, page, limit, total);
  }

  /** Reprend chaque ligne du panier au prix et à la disponibilité actuels du Catalogue. */
  private async priceItems(cart: Cart): Promise<OrderItem[]> {
    const restaurantId = cart.restaurant!.id;
    const unavailable: string[] = [];

    const items = await Promise.all(
      cart.items.map(async (line) => {
        const product = await this.catalogue.getProduct(
          restaurantId,
          line.productId,
        );
        if (!product?.isAvailable) {
          unavailable.push(line.name);
          return null;
        }
        let choices: SelectedChoice[];
        try {
          choices = resolveChoices(
            product,
            line.choices.map((choice) => choice.choiceId),
          );
        } catch (error) {
          if (error instanceof BadRequestException) {
            unavailable.push(line.name);
            return null;
          }
          throw error;
        }
        const unitPrice = unitPriceCents(product.priceCents, choices);
        return {
          productId: product.id,
          name: product.name,
          basePriceCents: product.priceCents,
          choices,
          unitPriceCents: unitPrice,
          quantity: line.quantity,
          lineTotalCents: unitPrice * line.quantity,
        };
      }),
    );

    if (unavailable.length > 0) {
      throw new ConflictException(
        `Articles plus disponibles, à retirer du panier : ${unavailable.join(', ')}`,
      );
    }
    return items as OrderItem[];
  }

  private async recordEvent(
    session: ClientSession,
    orderId: string,
    type: OrderEventType,
    payload: Record<string, unknown>,
    occurredAt: Date,
  ): Promise<void> {
    await this.events.create([{ orderId, type, payload, occurredAt }], {
      session,
    });
  }

  private async audit(
    session: ClientSession,
    entry: {
      orderId: string;
      action: string;
      actor: Actor;
      before: Record<string, unknown> | null;
      after: Record<string, unknown> | null;
      meta: RequestMeta;
    },
  ): Promise<void> {
    await this.auditLogs.create(
      [
        {
          orderId: entry.orderId,
          action: entry.action,
          actorType: entry.actor.type,
          actorId: entry.actor.id,
          before: entry.before,
          after: entry.after,
          ipAddress: entry.meta.ipAddress,
          userAgent: entry.meta.userAgent,
        },
      ],
      { session },
    );
  }
}

function toAddress(dto: AddressDto): Address {
  return {
    line1: dto.line1.trim(),
    line2: dto.line2?.trim() || null,
    postalCode: dto.postalCode.trim().toUpperCase(),
    city: dto.city.trim(),
    countryIsoCode: dto.countryIsoCode.toUpperCase(),
    latitude: dto.latitude ?? null,
    longitude: dto.longitude ?? null,
    instructions: dto.instructions?.trim() || null,
  };
}

function currencyOf(restaurant: CatalogueRestaurant): string {
  return restaurant.currencyCode.toUpperCase();
}
