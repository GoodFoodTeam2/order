import { PromotionType } from '../../promotions/promotion-type.enum';
import { OrderStatus } from '../order-status';
import { Order } from '../schemas/order.schema';

export class AddressResponseDto {
  line1: string;
  line2: string | null;
  postalCode: string;
  city: string;
  countryIsoCode: string;
  latitude: number | null;
  longitude: number | null;
  instructions: string | null;
}

export class OrderItemChoiceResponseDto {
  optionId: string;
  optionLabel: string;
  choiceId: string;
  label: string;
  priceDeltaCents: number;
}

export class OrderItemResponseDto {
  productId: string;
  name: string;
  basePriceCents: number;
  choices: OrderItemChoiceResponseDto[];
  unitPriceCents: number;
  quantity: number;
  lineTotalCents: number;
}

export class OrderPromotionResponseDto {
  promotionId: string;
  code: string | null;
  label: string;
  type: PromotionType;
  discountCents: number;
}

export class CustomerSnapshotResponseDto {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
}

export class OrderResponseDto {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  restaurantId: string;
  restaurantName: string;
  customer: CustomerSnapshotResponseDto;
  shippingAddress: AddressResponseDto;
  billingAddress: AddressResponseDto;
  items: OrderItemResponseDto[];
  promotions: OrderPromotionResponseDto[];
  notes: string[];
  currency: string;
  itemsTotalCents: number;
  shippingTotalCents: number;
  discountTotalCents: number;
  /** TVA incluse dans les prix ; ventilation non gérée pour l'instant (0). */
  taxTotalCents: number;
  /** Montant à payer : articles + livraison − réductions. */
  grandTotalCents: number;
  /** Validation du panier par le client (commande passée, pas encore payée). */
  submittedAt: Date;
  /** Heure de livraison choisie (début du créneau) ; `null` : dès que possible. */
  requestedDeliveryAt: Date | null;
  /** Paiement accepté ; `null` tant que le statut n'a pas été atteint (idem ci-dessous). */
  paidAt: Date | null;
  preparingAt: Date | null;
  completedAt: Date | null;
  deliveredAt: Date | null;
  cancelledAt: Date | null;
  createdAt: Date;
  updatedAt: Date;

  static fromSchema(order: Order): OrderResponseDto {
    const address = (value: Order['shippingAddress']): AddressResponseDto => ({
      line1: value.line1,
      line2: value.line2 ?? null,
      postalCode: value.postalCode,
      city: value.city,
      countryIsoCode: value.countryIsoCode,
      latitude: value.latitude ?? null,
      longitude: value.longitude ?? null,
      instructions: value.instructions ?? null,
    });

    return {
      id: order._id,
      orderNumber: order.orderNumber,
      status: order.status,
      restaurantId: order.restaurantId,
      restaurantName: order.restaurantName,
      customer: {
        id: order.customerSnapshot.id,
        firstName: order.customerSnapshot.firstName,
        lastName: order.customerSnapshot.lastName,
        email: order.customerSnapshot.email,
        phone: order.customerSnapshot.phone,
      },
      shippingAddress: address(order.shippingAddress),
      billingAddress: address(order.billingAddress),
      items: order.items.map((item) => ({
        productId: item.productId,
        name: item.name,
        basePriceCents: item.basePriceCents,
        choices: item.choices.map((choice) => ({
          optionId: choice.optionId,
          optionLabel: choice.optionLabel,
          choiceId: choice.choiceId,
          label: choice.label,
          priceDeltaCents: choice.priceDeltaCents,
        })),
        unitPriceCents: item.unitPriceCents,
        quantity: item.quantity,
        lineTotalCents: item.lineTotalCents,
      })),
      promotions: order.promotions.map((promotion) => ({
        promotionId: promotion.promotionId,
        code: promotion.code,
        label: promotion.label,
        type: promotion.type,
        discountCents: promotion.discountCents,
      })),
      notes: [...order.notes],
      currency: order.currency,
      itemsTotalCents: order.itemsTotalCents,
      shippingTotalCents: order.shippingTotalCents,
      discountTotalCents: order.discountTotalCents,
      taxTotalCents: order.taxTotalCents,
      grandTotalCents: order.grandTotalCents,
      submittedAt: order.submittedAt,
      requestedDeliveryAt: order.requestedDeliveryAt ?? null,
      // Commandes antérieures à l'ajout de ces champs : absents en base
      paidAt: order.paidAt ?? null,
      preparingAt: order.preparingAt ?? null,
      completedAt: order.completedAt ?? null,
      deliveredAt: order.deliveredAt ?? null,
      cancelledAt: order.cancelledAt ?? null,
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
    };
  }
}
