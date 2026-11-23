export interface OrderTotals {
  itemsTotalCents: number;
  shippingTotalCents: number;
  discountTotalCents: number;
  /**
   * TVA : les prix du Catalogue sont TTC. La ventilation de la TVA (taux par pays et
   * par type de produit) n'est pas encore définie : 0 en attendant, sans effet sur le total.
   */
  taxTotalCents: number;
  grandTotalCents: number;
}

/** Total à payer : articles + livraison − réductions (jamais négatif). */
export function computeOrderTotals(input: {
  lines: { lineTotalCents: number }[];
  shippingTotalCents: number;
  discounts: { discountCents: number }[];
}): OrderTotals {
  const itemsTotalCents = input.lines.reduce(
    (total, line) => total + line.lineTotalCents,
    0,
  );
  const discountTotalCents = input.discounts.reduce(
    (total, discount) => total + discount.discountCents,
    0,
  );
  const taxTotalCents = 0;

  return {
    itemsTotalCents,
    shippingTotalCents: input.shippingTotalCents,
    discountTotalCents,
    taxTotalCents,
    grandTotalCents: Math.max(
      itemsTotalCents + input.shippingTotalCents - discountTotalCents,
      0,
    ),
  };
}
