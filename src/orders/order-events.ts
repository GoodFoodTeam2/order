import { OrderStatus } from './order-status';
import { Order } from './schemas/order.schema';

/**
 * Événements publiés sur l'Event Bus (clé de routage = type).
 * La Livraison crée la livraison à `order.created` (avec le créneau choisi) et la planifie à
 * `order.status_changed` vers `paid` ;
 * le Reporting consomme l'ensemble.
 */
export enum OrderEventType {
  CREATED = 'order.created',
  STATUS_CHANGED = 'order.status_changed',
}

/** Contenu de `order.created` (version 1). */
export function orderCreatedPayload(order: Order): Record<string, unknown> {
  return {
    orderId: order._id,
    orderNumber: order.orderNumber,
    status: order.status,
    customerId: order.customerId,
    restaurantId: order.restaurantId,
    restaurantName: order.restaurantName,
    submittedAt: order.submittedAt.toISOString(),
    currency: order.currency,
    totals: {
      itemsTotalCents: order.itemsTotalCents,
      shippingTotalCents: order.shippingTotalCents,
      discountTotalCents: order.discountTotalCents,
      taxTotalCents: order.taxTotalCents,
      grandTotalCents: order.grandTotalCents,
    },
    items: order.items.map((item) => ({
      productId: item.productId,
      name: item.name,
      quantity: item.quantity,
      unitPriceCents: item.unitPriceCents,
      lineTotalCents: item.lineTotalCents,
      choices: item.choices.map((choice) => ({
        optionLabel: choice.optionLabel,
        label: choice.label,
      })),
    })),
    promotions: order.promotions.map((promotion) => ({
      promotionId: promotion.promotionId,
      code: promotion.code,
      type: promotion.type,
      discountCents: promotion.discountCents,
    })),
    // Données nécessaires à la livraison (pas d'e-mail : minimisation des données)
    delivery: {
      // Début du créneau choisi ; `null` : dès que possible (contrat : EVENTS.md de la Livraison)
      requestedAt: order.requestedDeliveryAt
        ? order.requestedDeliveryAt.toISOString()
        : null,
      address: order.shippingAddress,
      contact: {
        firstName: order.customerSnapshot.firstName,
        lastName: order.customerSnapshot.lastName,
        phone: order.customerSnapshot.phone,
      },
    },
  };
}

/** Contenu de `order.status_changed` (version 1). */
export function orderStatusChangedPayload(
  order: Pick<
    Order,
    | '_id'
    | 'orderNumber'
    | 'customerId'
    | 'restaurantId'
    | 'currency'
    | 'grandTotalCents'
  >,
  from: OrderStatus,
  to: OrderStatus,
  changedAt: Date,
): Record<string, unknown> {
  return {
    orderId: order._id,
    orderNumber: order.orderNumber,
    customerId: order.customerId,
    restaurantId: order.restaurantId,
    from,
    to,
    changedAt: changedAt.toISOString(),
    currency: order.currency,
    grandTotalCents: order.grandTotalCents,
  };
}
