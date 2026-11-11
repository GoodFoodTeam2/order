import { UnprocessableEntityException } from '@nestjs/common';
import { assertTransition, canTransition, OrderStatus } from './order-status';

const { CREATED, PAID, PREPARING, COMPLETED, CANCELLED } = OrderStatus;

describe('cycle de vie de la commande', () => {
  it.each([
    [CREATED, PAID],
    [CREATED, CANCELLED],
    [PAID, PREPARING],
    [PAID, CANCELLED],
    [PREPARING, COMPLETED],
    [PREPARING, CANCELLED],
  ])('autorise %s → %s', (from, to) => {
    expect(canTransition(from, to)).toBe(true);
    expect(() => assertTransition(from, to)).not.toThrow();
  });

  it.each([
    // Pas de préparation sans paiement accepté
    [CREATED, PREPARING],
    [CREATED, COMPLETED],
    [PAID, COMPLETED],
    [PREPARING, PAID],
    // États finaux
    [COMPLETED, CANCELLED],
    [CANCELLED, PAID],
    [CANCELLED, CANCELLED],
  ])('refuse %s → %s', (from, to) => {
    expect(canTransition(from, to)).toBe(false);
    expect(() => assertTransition(from, to)).toThrow(
      UnprocessableEntityException,
    );
  });
});
