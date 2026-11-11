import { generateOrderNumber } from './order-number';
import { computeOrderTotals } from './order-pricing';

describe('computeOrderTotals', () => {
  it('calcule articles + livraison − réductions', () => {
    expect(
      computeOrderTotals({
        lines: [{ lineTotalCents: 2680 }, { lineTotalCents: 700 }],
        shippingTotalCents: 250,
        discounts: [{ discountCents: 338 }, { discountCents: 250 }],
      }),
    ).toEqual({
      itemsTotalCents: 3380,
      shippingTotalCents: 250,
      discountTotalCents: 588,
      taxTotalCents: 0,
      grandTotalCents: 3042,
    });
  });

  it('sans réduction, le total est articles + livraison', () => {
    expect(
      computeOrderTotals({
        lines: [{ lineTotalCents: 1190 }],
        shippingTotalCents: 0,
        discounts: [],
      }).grandTotalCents,
    ).toBe(1190);
  });

  it('ne renvoie jamais un total négatif', () => {
    expect(
      computeOrderTotals({
        lines: [{ lineTotalCents: 500 }],
        shippingTotalCents: 0,
        discounts: [{ discountCents: 900 }],
      }).grandTotalCents,
    ).toBe(0);
  });
});

describe('generateOrderNumber', () => {
  it('produit un numéro lisible daté', () => {
    expect(generateOrderNumber(new Date('2026-11-11T10:00:00Z'))).toMatch(
      /^GF-20261111-[2-9A-HJKMNP-Z]{6}$/,
    );
  });

  it('produit des numéros différents', () => {
    const numbers = new Set(
      Array.from({ length: 200 }, () => generateOrderNumber()),
    );
    expect(numbers.size).toBe(200);
  });
});
