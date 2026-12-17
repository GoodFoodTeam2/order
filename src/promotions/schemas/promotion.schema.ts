import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { uuidv7 } from '../../common/uuid-v7';
import { PromotionType } from '../promotion-type.enum';

/**
 * Promotion applicable à la validation d'une commande.
 * Sans `code`, elle s'applique automatiquement dès que ses conditions sont remplies ;
 * avec un `code`, le client doit le saisir.
 */
@Schema({ collection: 'promotions', timestamps: true })
export class Promotion {
  @Prop({ type: String, default: () => uuidv7() })
  _id: string;

  /** Code promo en majuscules, ou `null` pour une promotion automatique. */
  @Prop({ type: String, default: null, uppercase: true, trim: true })
  code: string | null;

  /** Libellé affiché au client (« -10 % sur votre première commande »). */
  @Prop({ required: true })
  label: string;

  @Prop({ type: String, required: true, enum: PromotionType })
  type: PromotionType;

  /** Pourcentage (1 à 100) ou montant en centimes selon le type. */
  @Prop({ required: true, min: 0, default: 0 })
  value: number;

  /** Restaurant concerné, ou `null` pour tout le réseau. */
  @Prop({ type: String, default: null })
  restaurantId: string | null;

  /** Montant minimal des articles, en centimes. */
  @Prop({ required: true, min: 0, default: 0 })
  minimumItemsTotalCents: number;

  @Prop({ type: Date, required: true })
  startsAt: Date;

  /** Fin de validité (exclue), ou `null` sans limite. */
  @Prop({ type: Date, default: null })
  endsAt: Date | null;

  @Prop({ required: true, default: true })
  isActive: boolean;

  createdAt: Date;
  updatedAt: Date;
}

export type PromotionDocument = HydratedDocument<Promotion>;
export const PromotionSchema = SchemaFactory.createForClass(Promotion);

// Un code n'existe qu'une fois ; plusieurs promotions automatiques (code null) sont permises
PromotionSchema.index(
  { code: 1 },
  { unique: true, partialFilterExpression: { code: { $type: 'string' } } },
);
PromotionSchema.index({ isActive: 1, restaurantId: 1, code: 1 });
