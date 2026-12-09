import { JwtService } from '@nestjs/jwt';
import {
  AUTH_ROLE_NAMES,
  DEFAULT_JWT_AUDIENCE,
  DEFAULT_JWT_ISSUER,
} from '../../src/auth/auth-token';
import { UserRole } from '../../src/auth/user-role.enum';
import { uuidv7 } from '../../src/common/uuid-v7';

// useTestAuthKeys() doit être appelé avant createTestApp().
export const TEST_JWT_SIGNING_KEY =
  'cle-de-test-des-jetons-de-la-commande-32-caracteres';

const jwt = new JwtService();

export function useTestAuthKeys(): void {
  process.env.JWT_SIGNING_KEY = TEST_JWT_SIGNING_KEY;
}

/**
 * Jeton au format de l'Auth (HS256, `iss`, `aud`, rôle `Client` / `Franchise` / `Admin`,
 * `restaurant_id` pour un franchisé). Un franchisé sans `restaurantId` reçoit un restaurant
 * au hasard, comme l'Auth qui l'exige. Un rôle hors `UserRole` est écrit tel quel.
 */
export function signTestToken(
  payload: {
    sub: string;
    role: UserRole | string;
    restaurantId?: string;
    exp?: number;
  },
  secret = TEST_JWT_SIGNING_KEY,
): string {
  const { sub, exp } = payload;
  const role = payload.role as UserRole;
  const roleName = AUTH_ROLE_NAMES[role] ?? payload.role;
  const restaurantId =
    role === UserRole.FRANCHISEE
      ? (payload.restaurantId ?? uuidv7())
      : payload.restaurantId;
  return jwt.sign(
    {
      sub,
      role: roleName,
      ...(restaurantId && { restaurant_id: restaurantId }),
      ...(exp && { exp }),
    },
    {
      secret,
      algorithm: 'HS256',
      issuer: DEFAULT_JWT_ISSUER,
      audience: DEFAULT_JWT_AUDIENCE,
      ...(exp ? {} : { expiresIn: '5m' }),
    },
  );
}

export function bearer(token: string): string {
  return `Bearer ${token}`;
}
