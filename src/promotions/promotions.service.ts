import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  AppliedPromotion,
  applyPromotions,
  ineligibilityReason,
  PromotionContext,
  PromotionRule,
} from './promotion-rules';
import { Promotion } from './schemas/promotion.schema';

@Injectable()
export class PromotionsService {
  constructor(
    @InjectModel(Promotion.name) private readonly promotions: Model<Promotion>,
  ) {}

  /**
   * Promotions appliquées à une commande : toutes les promotions automatiques
   * éligibles, puis le code saisi par le client. Un code inconnu ou non éligible
   * est refusé (422) avec sa raison, plutôt qu'ignoré sans prévenir le client.
   */
  async resolve(
    context: PromotionContext,
    code?: string,
  ): Promise<AppliedPromotion[]> {
    const automatic = (
      await this.promotions
        .find({
          code: null,
          isActive: true,
          restaurantId: { $in: [null, context.restaurantId] },
        })
        .sort({ createdAt: 1 })
        .lean<Promotion[]>()
        .exec()
    )
      .map(toRule)
      .filter((promotion) => ineligibilityReason(promotion, context) === null);

    const rules = [...automatic];
    const normalizedCode = code?.trim().toUpperCase();
    if (normalizedCode) {
      const promotion = await this.promotions
        .findOne({ code: normalizedCode })
        .lean<Promotion>()
        .exec();
      if (!promotion) {
        throw new UnprocessableEntityException(
          `Code promo inconnu : ${normalizedCode}`,
        );
      }
      const reason = ineligibilityReason(toRule(promotion), context);
      if (reason) {
        throw new UnprocessableEntityException(
          `Code promo ${normalizedCode} non applicable : ${reason}`,
        );
      }
      rules.push(toRule(promotion));
    }

    return applyPromotions(rules, context);
  }
}

function toRule(promotion: Promotion): PromotionRule {
  return {
    id: promotion._id,
    code: promotion.code,
    label: promotion.label,
    type: promotion.type,
    value: promotion.value,
    restaurantId: promotion.restaurantId,
    minimumItemsTotalCents: promotion.minimumItemsTotalCents,
    startsAt: new Date(promotion.startsAt),
    endsAt: promotion.endsAt ? new Date(promotion.endsAt) : null,
    isActive: promotion.isActive,
  };
}
