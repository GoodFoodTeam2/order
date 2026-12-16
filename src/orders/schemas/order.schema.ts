import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { uuidv7 } from '../../common/uuid-v7';
import { PromotionType } from '../../promotions/promotion-type.enum';
import { OrderStatus } from '../order-status';

@Schema({ _id: false })
export class CustomerSnapshot {
  /** Client (référence externe vers le service Auth). */
  @Prop({ required: true })
  id: string;

  @Prop({ required: true })
  firstName: string;

  @Prop({ required: true })
  lastName: string;

  @Prop({ required: true })
  email: string;

  @Prop({ required: true })
  phone: string;
}

@Schema({ _id: false })
export class Address {
  @Prop({ required: true })
  line1: string;

  @Prop({ type: String, default: null })
  line2: string | null;

  @Prop({ required: true })
  postalCode: string;

  @Prop({ required: true })
  city: string;

  /** ISO 3166-1 alpha-2 (FR, BE, LU...). */
  @Prop({ required: true })
  countryIsoCode: string;

  @Prop({ type: Number, min: -90, max: 90, default: null })
  latitude?: number | null;

  @Prop({ type: Number, min: -180, max: 180, default: null })
  longitude?: number | null;

  /** Indications pour le livreur (digicode, étage...). */
  @Prop({ type: String, default: null })
  instructions: string | null;
}

@Schema({ _id: false })
export class OrderItemChoice {
  @Prop({ required: true })
  optionId: string;

  @Prop({ required: true })
  optionLabel: string;

  @Prop({ required: true })
  choiceId: string;

  @Prop({ required: true })
  label: string;

  @Prop({ required: true, min: 0 })
  priceDeltaCents: number;
}

@Schema({ _id: false })
export class OrderItem {
  @Prop({ required: true })
  productId: string;

  @Prop({ required: true })
  name: string;

  @Prop({ required: true, min: 0 })
  basePriceCents: number;

  @Prop({ type: [SchemaFactory.createForClass(OrderItemChoice)], default: [] })
  choices: OrderItemChoice[];

  @Prop({ required: true, min: 0 })
  unitPriceCents: number;

  @Prop({ required: true, min: 1 })
  quantity: number;

  @Prop({ required: true, min: 0 })
  lineTotalCents: number;
}

@Schema({ _id: false })
export class OrderPromotion {
  @Prop({ required: true })
  promotionId: string;

  @Prop({ type: String, default: null })
  code: string | null;

  @Prop({ required: true })
  label: string;

  @Prop({ type: String, required: true, enum: PromotionType })
  type: PromotionType;

  @Prop({ required: true, min: 0 })
  discountCents: number;
}

/**
 * Commande (collection ORDERS du dossier d'architecture). Les données du client, du
 * restaurant, des produits et des promotions sont copiées au moment de la validation :
 * l'historique reste figé même si le Catalogue ou le compte client changent.
 */
@Schema({ collection: 'orders', timestamps: true })
export class Order {
  @Prop({ type: String, default: () => uuidv7() })
  _id: string;

  /** Numéro lisible : GF-AAAAMMJJ-XXXXXX. */
  @Prop({ required: true, unique: true })
  orderNumber: string;

  @Prop({ required: true, index: true })
  customerId: string;

  /** Restaurant (référence externe vers le Catalogue), indexé avec la date ci-dessous. */
  @Prop({ required: true })
  restaurantId: string;

  @Prop({ required: true })
  restaurantName: string;

  @Prop({ type: String, required: true, enum: OrderStatus })
  status: OrderStatus;

  /** Date de validation du panier par le client. */
  @Prop({ type: Date, required: true })
  submittedAt: Date;

  /** Heure de livraison choisie (début du créneau) ; `null` : dès que possible. */
  @Prop({ type: Date, default: null })
  requestedDeliveryAt: Date | null;

  /** Date du paiement accepté, `null` tant que la commande n'est pas payée. */
  @Prop({ type: Date, default: null })
  paidAt: Date | null;

  /** Date de prise en charge par le restaurant. */
  @Prop({ type: Date, default: null })
  preparingAt: Date | null;

  /** Date de fin de la commande. */
  @Prop({ type: Date, default: null })
  completedAt: Date | null;

  /** Date de remise de la commande au client. */
  @Prop({ type: Date, default: null })
  deliveredAt?: Date | null;

  /** Date d'annulation (par le client, un administrateur ou un remboursement). */
  @Prop({ type: Date, default: null })
  cancelledAt: Date | null;

  /** ISO 4217 (EUR). */
  @Prop({ required: true })
  currency: string;

  @Prop({ required: true, min: 0 })
  itemsTotalCents: number;

  @Prop({ required: true, min: 0 })
  shippingTotalCents: number;

  @Prop({ required: true, min: 0 })
  taxTotalCents: number;

  @Prop({ required: true, min: 0 })
  discountTotalCents: number;

  @Prop({ required: true, min: 0 })
  grandTotalCents: number;

  @Prop({
    type: SchemaFactory.createForClass(CustomerSnapshot),
    required: true,
  })
  customerSnapshot: CustomerSnapshot;

  @Prop({ type: SchemaFactory.createForClass(Address), required: true })
  billingAddress: Address;

  @Prop({ type: SchemaFactory.createForClass(Address), required: true })
  shippingAddress: Address;

  @Prop({ type: [SchemaFactory.createForClass(OrderItem)], required: true })
  items: OrderItem[];

  @Prop({ type: [SchemaFactory.createForClass(OrderPromotion)], default: [] })
  promotions: OrderPromotion[];

  @Prop({ type: [String], default: [] })
  notes: string[];

  createdAt: Date;
  updatedAt: Date;
}

export type OrderDocument = HydratedDocument<Order>;
export const OrderSchema = SchemaFactory.createForClass(Order);
// Historique du client, trié par date puis identifiant (pagination stable)
OrderSchema.index({ customerId: 1, createdAt: -1, _id: -1 });
// Suivi des commandes d'un restaurant par le franchisé, même tri
OrderSchema.index({ restaurantId: 1, createdAt: -1, _id: -1 });
