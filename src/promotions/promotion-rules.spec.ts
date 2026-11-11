import {
  applyPromotions,
  ineligibilityReason,
  PromotionContext,
  PromotionRule,
} from './promotion-rules';
import { PromotionType } from './promotion-type.enum';

const RESTAURANT_ID = '01a181e3-dd36-735f-8c45-f1c0669670fe';
const NOW = new Date('2026-11-11T12:00:00Z');

const context: PromotionContext = {
  restaurantId: RESTAURANT_ID,
  itemsTotalCents: 3000,
  shippingTotalCents: 250,
  at: NOW,
};

function promotion(overrides: Partial<PromotionRule> = {}): PromotionRule {
  return {
    id: 'promo',
    code: null,
    label: 'Promo',
    type: PromotionType.PERCENTAGE,
    value: 10,
    restaurantId: null,
    minimumItemsTotalCents: 0,
    startsAt: new Date('2026-01-01T00:00:00Z'),
    endsAt: null,
    isActive: true,
    ...overrides,
  };
}

describe('ineligibilityReason', () => {
  it('accepte une promotion valide pour tout le réseau', () => {
    expect(ineligibilityReason(promotion(), context)).toBeNull();
  });

  it('accepte une promotion du restaurant de la commande', () => {
    expect(
      ineligibilityReason(promotion({ restaurantId: RESTAURANT_ID }), context),
    ).toBeNull();
  });

  it.each<[string, Partial<PromotionRule>]>([
    ['inactive', { isActive: false }],
    ['d’un autre restaurant', { restaurantId: 'autre' }],
    ['pas encore commencée', { startsAt: new Date('2026-12-01T00:00:00Z') }],
    ['expirée', { endsAt: NOW }],
    ['montant minimal non atteint', { minimumItemsTotalCents: 3001 }],
  ])('refuse une promotion %s', (_case, overrides) => {
    expect(ineligibilityReason(promotion(overrides), context)).not.toBeNull();
  });
});

describe('applyPromotions', () => {
  it('applique un pourcentage sur les articles (arrondi à l’inférieur)', () => {
    const [applied] = applyPromotions([promotion({ value: 15 })], {
      ...context,
      itemsTotalCents: 3333,
    });
    expect(applied.discountCents).toBe(499);
  });

  it('applique un montant fixe', () => {
    const [applied] = applyPromotions(
      [promotion({ type: PromotionType.FIXED_AMOUNT, value: 500 })],
      context,
    );
    expect(applied.discountCents).toBe(500);
  });

  it('offre les frais de livraison', () => {
    const [applied] = applyPromotions(
      [promotion({ type: PromotionType.FREE_DELIVERY, value: 0 })],
      context,
    );
    expect(applied.discountCents).toBe(250);
  });

  it('cumule les promotions sans dépasser le montant des articles', () => {
    const applied = applyPromotions(
      [
        promotion({ id: 'a', value: 50 }),
        promotion({ id: 'b', type: PromotionType.FIXED_AMOUNT, value: 2000 }),
        promotion({ id: 'c', type: PromotionType.FREE_DELIVERY }),
      ],
      context,
    );
    expect(applied.map((item) => item.discountCents)).toEqual([
      1500, 1500, 250,
    ]);
  });

  it('n’offre la livraison qu’une fois', () => {
    const applied = applyPromotions(
      [
        promotion({ id: 'a', type: PromotionType.FREE_DELIVERY }),
        promotion({ id: 'b', type: PromotionType.FREE_DELIVERY }),
      ],
      context,
    );
    expect(applied.map((item) => item.discountCents)).toEqual([250, 0]);
  });
});
