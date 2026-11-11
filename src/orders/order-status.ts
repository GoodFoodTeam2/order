import { UnprocessableEntityException } from '@nestjs/common';

/** Cycle de vie d'une commande (SCRUM-99). */
export enum OrderStatus {
  /** Créée : panier validé, total calculé, en attente de paiement. */
  CREATED = 'created',
  /** Payée : paiement accepté, transmise au restaurant. */
  PAID = 'paid',
  /** En préparation par le restaurant. */
  PREPARING = 'preparing',
  /** Terminée. */
  COMPLETED = 'completed',
  /** Annulée. */
  CANCELLED = 'cancelled',
}

/**
 * Transitions autorisées. Une commande n'est transmise au restaurant (préparation)
 * qu'une fois payée ; `completed` et `cancelled` sont des états finaux.
 */
export const ORDER_TRANSITIONS: Readonly<Record<OrderStatus, OrderStatus[]>> = {
  [OrderStatus.CREATED]: [OrderStatus.PAID, OrderStatus.CANCELLED],
  [OrderStatus.PAID]: [OrderStatus.PREPARING, OrderStatus.CANCELLED],
  [OrderStatus.PREPARING]: [OrderStatus.COMPLETED, OrderStatus.CANCELLED],
  [OrderStatus.COMPLETED]: [],
  [OrderStatus.CANCELLED]: [],
};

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
