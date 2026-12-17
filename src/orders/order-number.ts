import { randomInt } from 'node:crypto';

// Sans 0/O ni 1/I/L : lisible au téléphone et sur un ticket
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

/**
 * Numéro de commande lisible par le client et le restaurant : `GF-AAAAMMJJ-XXXXXX`.
 * 31^6 ≈ 887 millions de combinaisons par jour ; l'unicité est garantie par un index.
 */
export function generateOrderNumber(at: Date = new Date()): string {
  const date = at.toISOString().slice(0, 10).replace(/-/g, '');
  const suffix = Array.from(
    { length: 6 },
    () => ALPHABET[randomInt(ALPHABET.length)],
  ).join('');
  return `GF-${date}-${suffix}`;
}
