import { PromotionType } from './promotion-type.enum';

export interface PromotionRule {
  id: string;
  code: string | null;
  label: string;
  type: PromotionType;
  value: number;
  restaurantId: string | null;
  minimumItemsTotalCents: number;
  startsAt: Date;
  endsAt: Date | null;
  isActive: boolean;
}

export interface PromotionContext {
  restaurantId: string;
  itemsTotalCents: number;
  shippingTotalCents: number;
  at: Date;
}

export interface AppliedPromotion {
  promotionId: string;
  code: string | null;
  label: string;
  type: PromotionType;
  /** Réduction réellement accordée, en centimes. */
  discountCents: number;
}

/** Raison pour laquelle une promotion ne s'applique pas, ou `null` si elle s'applique. */
export function ineligibilityReason(
  promotion: PromotionRule,
  context: PromotionContext,
): string | null {
  if (!promotion.isActive) {
    return 'promotion inactive';
  }
  if (
    promotion.restaurantId !== null &&
    promotion.restaurantId !== context.restaurantId
  ) {
    return 'promotion réservée à un autre restaurant';
  }
  if (promotion.startsAt > context.at) {
    return 'promotion pas encore commencée';
  }
  if (promotion.endsAt !== null && promotion.endsAt <= context.at) {
    return 'promotion expirée';
  }
  if (context.itemsTotalCents < promotion.minimumItemsTotalCents) {
    return `montant minimal de ${promotion.minimumItemsTotalCents} centimes non atteint`;
  }
  return null;
}

/**
 * Calcule la réduction de chaque promotion. Les réductions sur les articles sont
 * calculées sur le montant des articles, puis plafonnées pour que le total des articles
 * ne devienne jamais négatif ; la livraison offerte est plafonnée aux frais de livraison.
 * Les promotions sont appliquées dans l'ordre reçu.
 */
export function applyPromotions(
  promotions: PromotionRule[],
  context: PromotionContext,
): AppliedPromotion[] {
  let remainingItems = context.itemsTotalCents;
  let remainingShipping = context.shippingTotalCents;

  return promotions.map((promotion) => {
    let discountCents: number;
    switch (promotion.type) {
      case PromotionType.PERCENTAGE:
        discountCents = Math.min(
          Math.floor(
            (context.itemsTotalCents * Math.min(promotion.value, 100)) / 100,
          ),
          remainingItems,
        );
        remainingItems -= discountCents;
        break;
      case PromotionType.FIXED_AMOUNT:
        discountCents = Math.min(promotion.value, remainingItems);
        remainingItems -= discountCents;
        break;
      case PromotionType.FREE_DELIVERY:
        discountCents = remainingShipping;
        remainingShipping = 0;
        break;
    }
    return {
      promotionId: promotion.id,
      code: promotion.code,
      label: promotion.label,
      type: promotion.type,
      discountCents,
    };
  });
}
