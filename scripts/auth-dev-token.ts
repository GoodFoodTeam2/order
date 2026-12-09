// DEV UNIQUEMENT : jeton au format du microservice Auth (HS256 signé avec JWT_SIGNING_KEY,
// iss / aud, rôle Client / Franchise / Admin, restaurant_id pour un franchisé), pour tester
// la Commande sans lancer l'Auth. Clé lue dans l'environnement ou dans le fichier .env.
import { JwtService } from '@nestjs/jwt';
import { isUUID } from 'class-validator';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import {
  AUTH_ROLE_NAMES,
  DEFAULT_JWT_AUDIENCE,
  DEFAULT_JWT_ISSUER,
} from '../src/auth/auth-token';
import { UserRole } from '../src/auth/user-role.enum';
import { uuidv7 } from '../src/common/uuid-v7';

const ENV_FILE = join(__dirname, '..', '.env');

const { values } = parseArgs({
  options: {
    role: { type: 'string', default: UserRole.CLIENT },
    user: { type: 'string' },
    // Restaurant du franchisé (un seul, comme dans l'Auth)
    restaurant: { type: 'string' },
    expires: { type: 'string', default: '8h' },
  },
});

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

if (existsSync(ENV_FILE)) {
  process.loadEnvFile(ENV_FILE);
}
const signingKey = process.env.JWT_SIGNING_KEY;
if (!signingKey) {
  fail(
    'JWT_SIGNING_KEY absente : copier dans .env la valeur du .env du dépôt auth.',
  );
}

const role = values.role as UserRole;
if (!Object.values(UserRole).includes(role)) {
  fail(`Rôle inconnu : ${role} (${Object.values(UserRole).join(', ')})`);
}

// Réutiliser --user pour retrouver le même panier d'un jeton à l'autre
const userId = values.user ?? uuidv7();

const restaurantId = values.restaurant;
if (role === UserRole.FRANCHISEE && !restaurantId) {
  fail('Un franchisé a un restaurant : --restaurant <uuid>.');
}
if (restaurantId && (role !== UserRole.FRANCHISEE || !isUUID(restaurantId))) {
  fail('--restaurant : UUID attendu, pour un franchisé seulement.');
}

const token = new JwtService().sign(
  {
    sub: userId,
    role: AUTH_ROLE_NAMES[role],
    ...(restaurantId && { restaurant_id: restaurantId }),
  },
  {
    secret: signingKey,
    algorithm: 'HS256',
    issuer: process.env.JWT_ISSUER || DEFAULT_JWT_ISSUER,
    audience: process.env.JWT_AUDIENCE || DEFAULT_JWT_AUDIENCE,
    expiresIn: values.expires as `${number}h`,
  },
);

console.error(
  `Utilisateur : ${userId} (${AUTH_ROLE_NAMES[role]})` +
    (restaurantId ? ` — restaurant : ${restaurantId}` : ''),
);
console.log(token);
