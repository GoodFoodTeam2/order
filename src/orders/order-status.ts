import { UnprocessableEntityException } from '@nestjs/common';

/** Cycle de vie d'une commande (SCRUM-99). */
export enum OrderStatus {
  /** Créée : panier validé, total calculé, en attente de paiement. */
  CREATED = 'created',
  /** Payée : paiement accepté, transmise au restaurant. */
  PAID = 'paid',
  /** En préparation par le restaurant. */
  PREPARING = 'preparing',
  /** Préparation terminée, prête à remettre au livreur. */
  COMPLETED = 'completed',
  /** Remise au client par le livreur. */
  DELIVERED = 'delivered',
  /** Annulée. */
  CANCELLED = 'cancelled',
}

/**
 * Transitions autorisées. Une commande n'est transmise au restaurant (préparation)
 * qu'une fois payée. La confirmation de remise vient du service Livraison.
 */
export const ORDER_TRANSITIONS: Readonly<Record<OrderStatus, OrderStatus[]>> = {
  [OrderStatus.CREATED]: [OrderStatus.PAID, OrderStatus.CANCELLED],
  [OrderStatus.PAID]: [OrderStatus.PREPARING, OrderStatus.CANCELLED],
  [OrderStatus.PREPARING]: [OrderStatus.COMPLETED, OrderStatus.CANCELLED],
  [OrderStatus.COMPLETED]: [OrderStatus.DELIVERED],
  [OrderStatus.DELIVERED]: [],
  [OrderStatus.CANCELLED]: [],
};

/**
 * Champ de la commande qui date l'entrée dans chaque statut (`created` est daté par
 * `submittedAt`). Utile notamment à la Livraison (heure de paiement).
 */
export const STATUS_DATE_FIELDS = {
  [OrderStatus.PAID]: 'paidAt',
  [OrderStatus.PREPARING]: 'preparingAt',
  [OrderStatus.COMPLETED]: 'completedAt',
  [OrderStatus.DELIVERED]: 'deliveredAt',
  [OrderStatus.CANCELLED]: 'cancelledAt',
} as const satisfies Partial<Record<OrderStatus, string>>;

export type StatusDateField =
  (typeof STATUS_DATE_FIELDS)[keyof typeof STATUS_DATE_FIELDS];

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return ORDER_TRANSITIONS[from].includes(to);
}

export function assertTransition(from: OrderStatus, to: OrderStatus): void {
  if (!canTransition(from, to)) {
    throw new UnprocessableEntityException(
      `Transition impossible : ${from} → ${to}`,
    );
  }
}
