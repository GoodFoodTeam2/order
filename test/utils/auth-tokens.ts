import { JwtService } from '@nestjs/jwt';
import { generateKeyPairSync } from 'node:crypto';
import { UserRole } from '../../src/auth/user-role.enum';

// useTestAuthKeys() doit être appelé avant createTestApp().
const keys = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

const jwt = new JwtService();

export function useTestAuthKeys(): void {
  process.env.AUTH_JWT_PUBLIC_KEY = keys.publicKey;
}

export function signTestToken(
  payload: {
    sub: string;
    role: UserRole | string;
    restaurantIds?: string[];
    exp?: number;
  },
  privateKey = keys.privateKey,
): string {
  return jwt.sign(payload, {
    privateKey,
    algorithm: 'RS256',
    ...(payload.exp ? {} : { expiresIn: '5m' }),
  });
}

export function bearer(token: string): string {
  return `Bearer ${token}`;
}
