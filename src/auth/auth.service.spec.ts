import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { generateKeyPairSync } from 'node:crypto';
import { AuthService } from './auth.service';
import { UserRole } from './user-role.enum';

const USER_ID = '01a181e3-dd40-7f7a-b7c4-3a8f6a2b5b04';
const RESTAURANT_ID = '01a181e3-dd40-7f7a-b7c4-000000000001';

function generateKeys() {
  return generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
}

describe('AuthService', () => {
  const jwt = new JwtService();
  const keys = generateKeys();

  function createService(publicKey?: string) {
    const config = { get: () => publicKey } as unknown as ConfigService;
    return new AuthService(jwt, config);
  }

  function sign(payload: object, privateKey = keys.privateKey) {
    return jwt.sign(payload, {
      privateKey,
      algorithm: 'RS256',
      expiresIn: '5m',
    });
  }

  it('renvoie l’utilisateur d’un jeton valide', async () => {
    const service = createService(keys.publicKey);

    await expect(
      service.verify(sign({ sub: USER_ID, role: UserRole.CLIENT })),
    ).resolves.toEqual({
      id: USER_ID,
      role: UserRole.CLIENT,
      restaurantIds: [],
    });
  });

  it('lit les restaurants accessibles d’un franchisé, sans doublon', async () => {
    const service = createService(keys.publicKey);

    await expect(
      service.verify(
        sign({
          sub: USER_ID,
          role: UserRole.FRANCHISEE,
          restaurantIds: [RESTAURANT_ID, RESTAURANT_ID],
        }),
      ),
    ).resolves.toEqual({
      id: USER_ID,
      role: UserRole.FRANCHISEE,
      restaurantIds: [RESTAURANT_ID],
    });
  });

  it('accepte une clé publique écrite sur une ligne avec des \\n', async () => {
    const service = createService(keys.publicKey.replace(/\n/g, '\\n'));

    await expect(
      service.verify(sign({ sub: USER_ID, role: UserRole.ADMIN })),
    ).resolves.toMatchObject({ role: UserRole.ADMIN });
  });

  it.each([
    [
      'signé avec une autre clé',
      () => sign({ sub: USER_ID, role: 'admin' }, generateKeys().privateKey),
    ],
    [
      'expiré',
      () =>
        jwt.sign(
          {
            sub: USER_ID,
            role: 'admin',
            exp: Math.floor(Date.now() / 1000) - 60,
          },
          { privateKey: keys.privateKey, algorithm: 'RS256' },
        ),
    ],
    ['sans rôle', () => sign({ sub: USER_ID })],
    ['avec un rôle inconnu', () => sign({ sub: USER_ID, role: 'superadmin' })],
    [
      'dont le sub n’est pas un UUID',
      () => sign({ sub: 'cecile', role: 'admin' }),
    ],
    [
      'dont les restaurants ne sont pas une liste',
      () => sign({ sub: USER_ID, role: 'franchisee', restaurantIds: 'r1' }),
    ],
    [
      'dont un restaurant n’est pas un UUID',
      () =>
        sign({
          sub: USER_ID,
          role: 'franchisee',
          restaurantIds: [RESTAURANT_ID, 'oberkampf'],
        }),
    ],
    ['mal formé', () => 'pas-un-jwt'],
  ])('refuse un jeton %s', async (_case, buildToken) => {
    const service = createService(keys.publicKey);

    await expect(service.verify(buildToken())).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('refuse tout jeton si la clé publique n’est pas configurée', async () => {
    const service = createService(undefined);

    await expect(
      service.verify(sign({ sub: USER_ID, role: UserRole.ADMIN })),
    ).rejects.toThrow(UnauthorizedException);
  });
});
