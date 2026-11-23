/** Valeur du réglage `trust proxy` d'Express. */
export type TrustProxySetting = boolean | number | string;

/**
 * Lit `TRUST_PROXY` : derrière Kong, l'adresse IP du client (`request.ip`, journal d'audit)
 * et le protocole viennent des en-têtes `X-Forwarded-*`. Ces en-têtes ne sont fiables que
 * s'ils sont posés par un proxy de confiance : désactivé par défaut (accès direct).
 *
 * - vide ou `false` : aucun proxy de confiance ;
 * - `true` : tous les proxys (à éviter si le service est joignable sans passer par Kong) ;
 * - un nombre : nombre de proxys de confiance devant le service (`1` : Kong seul) ;
 * - sinon : adresses ou plages de confiance, séparées par des virgules
 *   (`loopback`, `uniquelocal`, `10.0.0.0/8`...).
 */
export function parseTrustProxy(value: string | undefined): TrustProxySetting {
  const setting = value?.trim() ?? '';
  if (setting === '' || setting.toLowerCase() === 'false') {
    return false;
  }
  if (setting.toLowerCase() === 'true') {
    return true;
  }
  if (/^\d+$/.test(setting)) {
    return Number(setting);
  }
  return setting;
}
