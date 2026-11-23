import { IsInt, Max, Min } from 'class-validator';
import { MAX_ITEM_QUANTITY } from '../cart-pricing';

export class UpdateCartItemDto {
  /** Nouvelle quantité de la ligne. Pour retirer l'article, utiliser DELETE. */
  @IsInt()
  @Min(1)
  @Max(MAX_ITEM_QUANTITY)
  quantity: number;
}
