import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsOptional,
  IsUUID,
  Max,
  Min,
} from 'class-validator';
import { MAX_ITEM_QUANTITY } from '../cart-pricing';

export class AddCartItemDto {
  /** Identifiant (UUID) du restaurant du produit. */
  @IsUUID()
  restaurantId: string;

  /** Identifiant (UUID) du produit dans le Catalogue. */
  @IsUUID()
  productId: string;

  /** Quantité à ajouter (1 par défaut). */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MAX_ITEM_QUANTITY)
  quantity?: number;

  /** Identifiants des choix retenus pour les options du produit (cuisson, suppléments...). */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsUUID('all', { each: true })
  choiceIds?: string[];
}
