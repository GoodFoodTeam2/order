// DEV UNIQUEMENT — PROVISOIRE : imite le jeton supposé du microservice Auth
// (RS256, claims sub, role et restaurantIds pour un franchisé).
import { JwtService } from '@nestjs/jwt';
import { isUUID } from 'class-validator';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { UserRole } from '../src/auth/user-role.enum';
import { uuidv7 } from '../src/common/uuid-v7';

const PRIVATE_KEY_PATH = join(__dirname, '..', '.keys', 'auth-dev-private.pem');

const { values } = parseArgs({
  options: {
    role: { type: 'string', default: UserRole.CLIENT },
    user: { type: 'string' },
    // Restaurant géré par un franchisé ; à répéter pour en donner plusieurs
    restaurant: { type: 'string', multiple: true, default: [] },
    expires: { type: 'string', default: '8h' },
  },
});

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

if (!existsSync(PRIVATE_KEY_PATH)) {
  fail('Clé privée absente : lancer d’abord `npm run auth:dev-keys`.');
}

const role = values.role as UserRole;
if (!Object.values(UserRole).includes(role)) {
  fail(`Rôle inconnu : ${role} (${Object.values(UserRole).join(', ')})`);
}

// Réutiliser --user pour retrouver le même panier d'un jeton à l'autre
const userId = values.user ?? uuidv7();

const restaurantIds = values.restaurant;
const invalid = restaurantIds.filter((id) => !isUUID(id));
if (invalid.length > 0) {
  fail(
    `Identifiant de restaurant invalide (UUID attendu) : ${invalid.join(', ')}`,
  );
}

const token = new JwtService().sign(
  { sub: userId, role, ...(restaurantIds.length > 0 && { restaurantIds }) },
  {
    privateKey: readFileSync(PRIVATE_KEY_PATH, 'utf8'),
    algorithm: 'RS256',
    expiresIn: values.expires as `${number}h`,
  },
);

console.error(
  `Utilisateur : ${userId} (${role})` +
    (restaurantIds.length > 0
      ? ` — restaurants : ${restaurantIds.join(', ')}`
      : ''),
);
console.log(token);
