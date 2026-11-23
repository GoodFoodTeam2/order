// DEV UNIQUEMENT — PROVISOIRE : clés de test tant que le microservice Auth ne fournit pas sa clé publique.
import { generateKeyPairSync } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const KEYS_DIR = join(__dirname, '..', '.keys');
const PRIVATE_KEY_PATH = join(KEYS_DIR, 'auth-dev-private.pem');
const PUBLIC_KEY_PATH = join(KEYS_DIR, 'auth-dev-public.pem');

if (existsSync(PRIVATE_KEY_PATH) && !process.argv.includes('--force')) {
  console.error(
    `Des clés existent déjà dans ${KEYS_DIR}. Relancer avec --force pour les remplacer.`,
  );
  process.exit(1);
}

const { publicKey, privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

mkdirSync(KEYS_DIR, { recursive: true });
writeFileSync(PRIVATE_KEY_PATH, privateKey);
writeFileSync(PUBLIC_KEY_PATH, publicKey);

console.log(`Clés écrites dans ${KEYS_DIR} (ignoré par git).\n`);
console.log('Ajouter cette ligne au fichier .env puis redémarrer l’API :\n');
console.log(`AUTH_JWT_PUBLIC_KEY="${publicKey.trim().replace(/\n/g, '\\n')}"`);
