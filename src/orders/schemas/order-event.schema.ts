import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';
import { uuidv7 } from '../../common/uuid-v7';

/**
 * Événement du cycle de vie d'une commande (collection ORDER_EVENTS du dossier
 * d'architecture). Il sert aussi de boîte d'envoi (« outbox ») : il est écrit dans la
 * même transaction que la commande, puis publié sur RabbitMQ par `OrderEventsRelay`.
 * Aucun événement n'est donc perdu si RabbitMQ est indisponible (ENF-01).
 */
@Schema({ collection: 'order_events', timestamps: true })
export class OrderEvent {
  /** Identifiant de l'événement, repris comme `messageId` AMQP (dédoublonnage). */
  @Prop({ type: String, default: () => uuidv7() })
  _id: string;

  @Prop({ required: true, index: true })
  orderId: string;

  /** `order.created`, `order.status_changed`... (clé de routage RabbitMQ). */
  @Prop({ required: true })
  type: string;

  @Prop({ required: true, default: 1 })
  version: number;

  @Prop({ type: Date, required: true })
  occurredAt: Date;

  /** Contenu publié dans `data`. */
  @Prop({ type: MongooseSchema.Types.Mixed, required: true })
  payload: Record<string, unknown>;

  /** Date de publication sur RabbitMQ, `null` tant que l'événement est en attente. */
  @Prop({ type: Date, default: null })
  publishedAt: Date | null;

  /** Réservation par une instance du service pendant la publication. */
  @Prop({ type: Date, default: null })
  lockedUntil: Date | null;

  @Prop({ required: true, default: 0 })
  publishAttempts: number;

  @Prop({ type: String, default: null })
  lastError: string | null;

  createdAt: Date;
  updatedAt: Date;
}

export type OrderEventDocument = HydratedDocument<OrderEvent>;
export const OrderEventSchema = SchemaFactory.createForClass(OrderEvent);
// Recherche des événements à publier, du plus ancien au plus récent
OrderEventSchema.index({ publishedAt: 1, occurredAt: 1 });
