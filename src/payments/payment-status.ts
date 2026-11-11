/** Suivi de l'état d'un paiement (SCRUM-100). */
export enum PaymentStatus {
  /** En attente : paiement créé chez le prestataire, le client n'a pas encore payé. */
  PENDING = 'pending',
  /** Accepté par le prestataire : la commande passe à `paid`. */
  ACCEPTED = 'accepted',
  /** Refusé (carte refusée, authentification échouée, abandon). Le client peut réessayer. */
  REFUSED = 'refused',
  /** Remboursé. */
  REFUNDED = 'refunded',
}

/**
 * Transitions autorisées. `refused → accepted` : chez Stripe, un client peut réessayer
 * le même paiement avec une autre carte après un refus.
 */
const PAYMENT_TRANSITIONS: Readonly<Record<PaymentStatus, PaymentStatus[]>> = {
  [PaymentStatus.PENDING]: [PaymentStatus.ACCEPTED, PaymentStatus.REFUSED],
  [PaymentStatus.REFUSED]: [PaymentStatus.ACCEPTED],
  [PaymentStatus.ACCEPTED]: [PaymentStatus.REFUNDED],
  [PaymentStatus.REFUNDED]: [],
};

/** Statuts depuis lesquels on peut atteindre `to`. */
export function statusesLeadingTo(to: PaymentStatus): PaymentStatus[] {
  return (Object.keys(PAYMENT_TRANSITIONS) as PaymentStatus[]).filter((from) =>
    PAYMENT_TRANSITIONS[from].includes(to),
  );
}

export function canTransitionPayment(
  from: PaymentStatus,
  to: PaymentStatus,
): boolean {
  return PAYMENT_TRANSITIONS[from].includes(to);
}
