import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { uuidv7 } from '../../common/uuid-v7';
import { PaymentStatus } from '../payment-status';

/**
 * Paiement d'une commande (collection ORDER_PAYMENTS du dossier d'architecture).
 * Plusieurs paiements par commande sont possibles (nouvel essai après un refus).
 *
 * Aucune donnée de carte n'est stockée (ENF-05) : seulement le prestataire, l'identifiant
 * du paiement chez lui, le montant et le statut.
 */
@Schema({ collection: 'order_payments', timestamps: true })
export class OrderPayment {
  @Prop({ type: String, default: () => uuidv7() })
  _id: string;

  @Prop({ required: true, index: true })
  orderId: string;

  /** Client propriétaire de la commande (contrôle d'accès). */
  @Prop({ required: true })
  customerId: string;

  /** `stripe`, `fake` (développement) ou `none` (commande à 0 €). */
  @Prop({ required: true })
  provider: string;

  @Prop({ type: String, required: true, enum: PaymentStatus })
  status: PaymentStatus;

  @Prop({ required: true, min: 0 })
  amountCents: number;

  @Prop({ required: true })
  currency: string;

  /** Identifiant du paiement chez le prestataire (PaymentIntent Stripe `pi_...`). */
  @Prop({ type: String, default: null })
  authorizationId: string | null;

  /** Raison du refus communiquée par le prestataire. */
  @Prop({ type: String, default: null })
  failureReason: string | null;

  @Prop({ type: String, default: null })
  refundId: string | null;

  @Prop({ type: Date, default: null })
  acceptedAt: Date | null;

  @Prop({ type: Date, default: null })
  refusedAt: Date | null;

  @Prop({ type: Date, default: null })
  refundedAt: Date | null;

  createdAt: Date;
  updatedAt: Date;
}

export type OrderPaymentDocument = HydratedDocument<OrderPayment>;
export const OrderPaymentSchema = SchemaFactory.createForClass(OrderPayment);
OrderPaymentSchema.index(
  { provider: 1, authorizationId: 1 },
  {
    unique: true,
    partialFilterExpression: { authorizationId: { $type: 'string' } },
  },
);
