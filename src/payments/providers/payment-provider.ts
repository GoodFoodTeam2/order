import { IncomingHttpHeaders } from 'node:http';

/** Jeton d'injection du prestataire de paiement configuré (`PAYMENT_PROVIDER`). */
export const PAYMENT_PROVIDER = Symbol('PAYMENT_PROVIDER');

export interface CreateProviderPaymentInput {
  /** Identifiant du paiement côté Good Food, utilisé comme clé d'idempotence. */
  paymentId: string;
  orderId: string;
  orderNumber: string;
  amountCents: number;
  /** ISO 4217 (EUR). */
  currency: string;
}

export interface ProviderPayment {
  /** Identifiant du paiement chez le prestataire (PaymentIntent Stripe : `pi_...`). */
  providerPaymentId: string;
  /**
   * Secret transmis au front (web, mobile) pour que le client saisisse sa carte
   * **directement chez le prestataire** (Stripe Elements / PaymentSheet). Jamais stocké.
   */
  clientSecret: string | null;
}

export interface ProviderRefund {
  refundId: string;
  /** `false` si le prestataire traite le remboursement plus tard (confirmé par webhook). */
  succeeded: boolean;
}

/** Notification du prestataire, déjà vérifiée (signature) et traduite. */
export type ProviderEvent =
  | { kind: 'payment_succeeded'; eventId: string; providerPaymentId: string }
  | {
      kind: 'payment_failed';
      eventId: string;
      providerPaymentId: string;
      reason: string | null;
    }
  | { kind: 'refund_succeeded'; eventId: string; providerPaymentId: string }
  | { kind: 'ignored'; eventId: string; type: string };

/**
 * Prestataire de paiement. Aucune donnée de carte ne transite par Good Food (ENF-05) :
 * le service crée le paiement, le client paie chez le prestataire, et le résultat
 * arrive par webhook signé.
 */
export interface PaymentProvider {
  readonly name: string;

  createPayment(input: CreateProviderPaymentInput): Promise<ProviderPayment>;

  /** Secret client d'un paiement en attente, pour reprendre le paiement. */
  getClientSecret(providerPaymentId: string): Promise<string | null>;

  refund(input: {
    providerPaymentId: string;
    amountCents: number;
    idempotencyKey: string;
  }): Promise<ProviderRefund>;

  /** Vérifie la signature du webhook et le traduit. Lève une erreur si la signature est invalide. */
  parseWebhook(rawBody: Buffer, headers: IncomingHttpHeaders): ProviderEvent;
}

/** Erreur de signature ou de format d'un webhook. */
export class InvalidWebhookError extends Error {}
