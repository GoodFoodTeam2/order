import { UserRole } from './user-role.enum';

/**
 * Format des jetons d'accès émis par le microservice Auth (`TokenService`, dépôt `auth`),
 * le même pour tous les services (Livraison, Reporting, Kong).
 */

/** Émetteur attendu (`iss`), sauf `JWT_ISSUER`. */
export const DEFAULT_JWT_ISSUER = 'GoodFood.Auth';

/** Audience attendue (`aud`), sauf `JWT_AUDIENCE`. */
export const DEFAULT_JWT_AUDIENCE = 'GoodFood.Services';

/** Tolérance sur `exp` et `nbf`, en secondes (horloges des services légèrement décalées). */
export const CLOCK_TOLERANCE_SECONDS = 60;

/**
 * Nom de chaque rôle de la Commande dans le jeton (`AppRoles` de l'Auth). Les autres rôles
 * de l'Auth (`Courier`, `InternalService`) n'ont aucune route dans la Commande : refusés.
 */
export const AUTH_ROLE_NAMES: Readonly<Record<UserRole, string>> = {
  [UserRole.CLIENT]: 'Client',
  [UserRole.FRANCHISEE]: 'Franchise',
  [UserRole.ADMIN]: 'Admin',
};

/** Rôle de la Commande correspondant au claim `role` du jeton, s'il y en a un. */
export function roleFromToken(name: unknown): UserRole | undefined {
  return (Object.keys(AUTH_ROLE_NAMES) as UserRole[]).find(
    (role) => AUTH_ROLE_NAMES[role] === name,
  );
}
