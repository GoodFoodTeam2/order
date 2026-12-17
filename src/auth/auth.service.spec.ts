import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { AuthService } from './auth.service';
import { UserRole } from './user-role.enum';

const USER_ID = '01a181e3-dd40-7f7a-b7c4-3a8f6a2b5b04';
const RESTAURANT_ID = '01a181e3-dd40-7f7a-b7c4-000000000001';
const SIGNING_KEY = 'cle-de-test-de-la-commande-32-caracteres-au-moins';

describe('AuthService', () => {
  const jwt = new JwtService();

  function createService(settings: Record<string, string | undefined> = {}) {
    const values: Record<string, string | undefined> = {
      JWT_SIGNING_KEY: SIGNING_KEY,
      ...settings,
    };
    const config = {
      get: (name: string) => values[name],
    } as unknown as ConfigService;
    return new AuthService(jwt, config);
  }

  /** Jeton au format de l'Auth (HS256, `iss`, `aud`). */
  function sign(
    payload: object,
    options: {
      secret?: string;
      issuer?: string;
      audience?: string;
      expiresIn?: number;
    } = {},
  ) {
    return jwt.sign(payload, {
      secret: options.secret ?? SIGNING_KEY,
      algorithm: 'HS256',
      issuer: options.issuer ?? 'GoodFood.Auth',
      audience: options.audience ?? 'GoodFood.Services',
      expiresIn: options.expiresIn ?? 300,
    });
  }

  it.each([
    ['Client', UserRole.CLIENT],
    ['Admin', UserRole.ADMIN],
  ])('lit le rôle %s de l’Auth', async (name, role) => {
    await expect(
      createService().verify(sign({ sub: USER_ID, role: name })),
    ).resolves.toEqual({ id: USER_ID, role, restaurantIds: [] });
  });

  it('lit le restaurant d’un franchisé (claim restaurant_id)', async () => {
    await expect(
      createService().verify(
        sign({ sub: USER_ID, role: 'Franchise', restaurant_id: RESTAURANT_ID }),
      ),
    ).resolves.toEqual({
      id: USER_ID,
      role: UserRole.FRANCHISEE,
      restaurantIds: [RESTAURANT_ID],
    });
  });

  it('accepte l’émetteur et l’audience configurés', async () => {
    const service = createService({
      JWT_ISSUER: 'Auth.Recette',
      JWT_AUDIENCE: 'Services.Recette',
    });

    await expect(
      service.verify(
        sign(
          { sub: USER_ID, role: 'Admin' },
          { issuer: 'Auth.Recette', audience: 'Services.Recette' },
        ),
      ),
    ).resolves.toMatchObject({ role: UserRole.ADMIN });
  });

  it('tolère un léger décalage d’horloge sur l’expiration', async () => {
    const token = jwt.sign(
      {
        sub: USER_ID,
        role: 'Client',
        exp: Math.floor(Date.now() / 1000) - 30,
      },
      {
        secret: SIGNING_KEY,
        algorithm: 'HS256',
        issuer: 'GoodFood.Auth',
        audience: 'GoodFood.Services',
      },
    );

    await expect(createService().verify(token)).resolves.toMatchObject({
      role: UserRole.CLIENT,
    });
  });

  it.each([
    [
      'signé avec une autre clé',
      () =>
        sign(
          { sub: USER_ID, role: 'Admin' },
          { secret: 'une-autre-cle-de-32-caracteres-au-moins' },
        ),
    ],
    [
      'expiré',
      () =>
        jwt.sign(
          {
            sub: USER_ID,
            role: 'Admin',
            exp: Math.floor(Date.now() / 1000) - 120,
          },
          {
            secret: SIGNING_KEY,
            algorithm: 'HS256',
            issuer: 'GoodFood.Auth',
            audience: 'GoodFood.Services',
          },
        ),
    ],
    [
      'd’un autre émetteur',
      () => sign({ sub: USER_ID, role: 'Admin' }, { issuer: 'Autre' }),
    ],
    [
      'pour une autre audience',
      () => sign({ sub: USER_ID, role: 'Admin' }, { audience: 'Autre' }),
    ],
    ['sans rôle', () => sign({ sub: USER_ID })],
    ['avec un rôle inconnu', () => sign({ sub: USER_ID, role: 'superadmin' })],
    [
      'avec un ancien nom de rôle (minuscules)',
      () => sign({ sub: USER_ID, role: 'admin' }),
    ],
    [
      'd’un livreur (aucune route dans la Commande)',
      () => sign({ sub: USER_ID, role: 'Courier' }),
    ],
    [
      'd’un service interne',
      () => sign({ sub: USER_ID, role: 'InternalService' }),
    ],
    [
      'dont le sub n’est pas un UUID',
      () => sign({ sub: 'cecile', role: 'Admin' }),
    ],
    [
      'de franchisé sans restaurant',
      () => sign({ sub: USER_ID, role: 'Franchise' }),
    ],
    [
      'de franchisé dont le restaurant n’est pas un UUID',
      () =>
        sign({ sub: USER_ID, role: 'Franchise', restaurant_id: 'oberkampf' }),
    ],
    ['mal formé', () => 'pas-un-jwt'],
  ])('refuse un jeton %s', async (_case, buildToken) => {
    await expect(createService().verify(buildToken())).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('refuse un jeton RS256, même au bon format', async () => {
    const { generateKeyPairSync } = await import('node:crypto');
    const { privateKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      publicKeyEncoding: { type: 'spki', format: 'pem' },
    });
    const token = jwt.sign(
      { sub: USER_ID, role: 'Admin' },
      {
        privateKey,
        algorithm: 'RS256',
        issuer: 'GoodFood.Auth',
        audience: 'GoodFood.Services',
        expiresIn: 300,
      },
    );

    await expect(createService().verify(token)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('refuse tout jeton si la clé n’est pas configurée', async () => {
    const service = createService({ JWT_SIGNING_KEY: undefined });

    await expect(
      service.verify(sign({ sub: USER_ID, role: 'Admin' })),
    ).rejects.toThrow(UnauthorizedException);
  });
});
