/**
 * Heure de livraison choisie par le client (créneau de la Livraison, SCRUM-103).
 *
 * Le client choisit parmi les créneaux renvoyés par la Livraison
 * (`GET /delivery/v1/restaurants/{restaurantId}/delivery-slots`, champ `startsAt`). La
 * Commande ne fait qu'un contrôle de forme ; la Livraison vérifie le créneau complet
 * (horaires du restaurant, temps de préparation) à réception de `order.created`.
 */

/** Durée d'un créneau : un début de créneau tombe sur :00, :15, :30 ou :45. */
export const SLOT_MINUTES = 15;
/** Créneaux proposés jusqu'à 7 jours à l'avance. */
export const HORIZON_DAYS = 7;

const MINUTE_MS = 60 * 1000;

/**
 * Raison du refus de l'heure demandée, ou `null` si elle a la forme d'un début de créneau.
 * Fonction pure : l'heure courante est reçue en paramètre.
 */
export function requestedDeliveryAtError(
  requestedAt: Date,
  now: Date,
): string | null {
  const time = requestedAt.getTime();
  if (Number.isNaN(time)) {
    return 'requestedDeliveryAt n’est pas une date valide';
  }
  // Fuseaux des restaurants (FR, BE, LU) décalés d'heures entières : un début de créneau en
  // heure locale tombe aussi sur un quart d'heure en UTC.
  if (time % (SLOT_MINUTES * MINUTE_MS) !== 0) {
    return 'requestedDeliveryAt doit être un début de créneau (toutes les 15 minutes)';
  }
  if (time <= now.getTime()) {
    return 'requestedDeliveryAt doit être dans le futur';
  }
  if (time > now.getTime() + HORIZON_DAYS * 24 * 60 * MINUTE_MS) {
    return `requestedDeliveryAt doit être dans les ${HORIZON_DAYS} prochains jours`;
  }
  return null;
}
