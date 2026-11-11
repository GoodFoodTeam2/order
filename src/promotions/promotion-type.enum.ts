export enum PromotionType {
  /** Réduction en pourcentage du montant des articles (`value` : 1 à 100). */
  PERCENTAGE = 'percentage',
  /** Réduction d'un montant fixe sur les articles (`value` en centimes). */
  FIXED_AMOUNT = 'fixed_amount',
  /** Frais de livraison offerts (`value` ignoré). */
  FREE_DELIVERY = 'free_delivery',
}
