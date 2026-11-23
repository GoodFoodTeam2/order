import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { uuidv7 } from '../../common/uuid-v7';

@Schema({ _id: false })
export class CartItemChoice {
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
export class CartItem {
  /** Identifiant de la ligne (UUID v7), utilisé pour la modifier ou la supprimer. */
  @Prop({ required: true, default: () => uuidv7() })
  id: string;

  @Prop({ required: true })
  productId: string;

  /** Nom du produit au moment de l'ajout. */
  @Prop({ required: true })
  name: string;

  /** Prix du produit seul, en centimes, au moment de l'ajout. */
  @Prop({ required: true, min: 0 })
  basePriceCents: number;

  @Prop({ type: [SchemaFactory.createForClass(CartItemChoice)], default: [] })
  choices: CartItemChoice[];

  /** Prix unitaire (produit + choix), en centimes. */
  @Prop({ required: true, min: 0 })
  unitPriceCents: number;

  @Prop({ required: true, min: 1 })
  quantity: number;

  @Prop({ required: true, min: 0 })
  lineTotalCents: number;
}

@Schema({ _id: false })
export class CartRestaurant {
  @Prop({ required: true })
  id: string;

  @Prop({ required: true })
  name: string;

  @Prop({ required: true })
  currencyCode: string;
}

/**
 * Panier d'un client : un seul par client, persistant entre deux connexions.
 * Un panier ne contient que des produits d'un même restaurant.
 */
@Schema({
  collection: 'carts',
  timestamps: true,
  // Refuse d'écraser un panier modifié entre-temps par une autre requête (autre instance, autre appareil)
  optimisticConcurrency: true,
})
export class Cart {
  @Prop({ type: String, default: () => uuidv7() })
  _id: string;

  /** Client propriétaire (référence externe vers le service Auth). */
  @Prop({ required: true, unique: true })
  customerId: string;

  @Prop({ type: SchemaFactory.createForClass(CartRestaurant), default: null })
  restaurant: CartRestaurant | null;

  @Prop({ type: [SchemaFactory.createForClass(CartItem)], default: [] })
  items: CartItem[];

  /** Somme des lignes, en centimes. Recalculée à chaque modification. */
  @Prop({ required: true, default: 0, min: 0 })
  itemsTotalCents: number;

  createdAt: Date;
  updatedAt: Date;
}

export type CartDocument = HydratedDocument<Cart>;
export const CartSchema = SchemaFactory.createForClass(Cart);
