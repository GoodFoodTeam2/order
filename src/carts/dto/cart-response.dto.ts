import { Cart } from '../schemas/cart.schema';

export class CartItemChoiceResponseDto {
  optionId: string;
  optionLabel: string;
  choiceId: string;
  label: string;
  priceDeltaCents: number;
}

export class CartItemResponseDto {
  /** Identifiant de la ligne, à utiliser pour la modifier ou la supprimer. */
  id: string;
  productId: string;
  name: string;
  basePriceCents: number;
  choices: CartItemChoiceResponseDto[];
  /** Prix unitaire (produit + choix), en centimes. */
  unitPriceCents: number;
  quantity: number;
  lineTotalCents: number;
}

export class CartRestaurantResponseDto {
  id: string;
  name: string;
  currencyCode: string;
}

export class CartResponseDto {
  /** `null` tant que le client n'a jamais rien ajouté. */
  id: string | null;
  restaurant: CartRestaurantResponseDto | null;
  items: CartItemResponseDto[];
  /** Nombre total d'articles (somme des quantités). */
  itemsCount: number;
  /** Total du panier en centimes, hors frais de livraison et promotions. */
  itemsTotalCents: number;
  updatedAt: Date | null;

  static empty(): CartResponseDto {
    return {
      id: null,
      restaurant: null,
      items: [],
      itemsCount: 0,
      itemsTotalCents: 0,
      updatedAt: null,
    };
  }

  static fromSchema(cart: Cart): CartResponseDto {
    return {
      id: cart._id,
      restaurant: cart.restaurant
        ? {
            id: cart.restaurant.id,
            name: cart.restaurant.name,
            currencyCode: cart.restaurant.currencyCode,
          }
        : null,
      items: cart.items.map((item) => ({
        id: item.id,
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
      itemsCount: cart.items.reduce((count, item) => count + item.quantity, 0),
      itemsTotalCents: cart.itemsTotalCents,
      updatedAt: cart.updatedAt ?? null,
    };
  }
}
