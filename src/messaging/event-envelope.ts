/**
 * Format commun des messages publiés sur l'Event Bus (RabbitMQ).
 * PROVISOIRE : le catalogue d'événements commun (SCRUM-110) n'est pas encore défini ;
 * ce format sera aligné dessus.
 */
export interface EventEnvelope<T = Record<string, unknown>> {
  /** Identifiant unique de l'événement (UUID v7) : permet aux consommateurs de dédoublonner. */
  id: string;
  /** Type de l'événement, identique à la clé de routage (`order.created`...). */
  type: string;
  /** Version du contenu de `data` pour ce type. */
  version: number;
  /** Date de l'événement métier (ISO 8601). */
  occurredAt: string;
  /** Service émetteur. */
  source: string;
  data: T;
}

export const EVENT_SOURCE = 'order-service';
