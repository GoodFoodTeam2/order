import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';
import { uuidv7 } from '../../common/uuid-v7';

export enum ActorType {
  CUSTOMER = 'customer',
  ADMIN = 'admin',
  /** Franchisé du restaurant de la commande (suivi de la préparation). */
  FRANCHISEE = 'franchisee',
  /** Le service lui-même (paiement confirmé par le prestataire...). */
  SYSTEM = 'system',
}

/** Journal d'audit des commandes (collection ORDER_AUDIT_LOGS du dossier d'architecture). */
@Schema({
  collection: 'order_audit_logs',
  timestamps: { createdAt: true, updatedAt: false },
})
export class OrderAuditLog {
  @Prop({ type: String, default: () => uuidv7() })
  _id: string;

  @Prop({ required: true, index: true })
  orderId: string;

  /** `order.created`, `order.status_changed`... */
  @Prop({ required: true })
  action: string;

  @Prop({ type: String, required: true, enum: ActorType })
  actorType: ActorType;

  /** Utilisateur à l'origine de l'action, `null` pour le système. */
  @Prop({ type: String, default: null })
  actorId: string | null;

  @Prop({ type: MongooseSchema.Types.Mixed, default: null })
  before: Record<string, unknown> | null;

  @Prop({ type: MongooseSchema.Types.Mixed, default: null })
  after: Record<string, unknown> | null;

  @Prop({ type: String, default: null })
  ipAddress: string | null;

  @Prop({ type: String, default: null })
  userAgent: string | null;

  createdAt: Date;
}

export type OrderAuditLogDocument = HydratedDocument<OrderAuditLog>;
export const OrderAuditLogSchema = SchemaFactory.createForClass(OrderAuditLog);
