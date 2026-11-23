import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { isUUID } from 'class-validator';
import { AuthenticatedUser, UserRole } from './user-role.enum';

/**
 * Vérification des jetons d'accès.
 * PROVISOIRE : vérification d'un JWT en attendant la méthode retenue par le microservice Auth.
 */
@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly publicKey?: string;

  constructor(
    private readonly jwt: JwtService,
    config: ConfigService,
  ) {
    // Les fichiers .env stockent souvent la clé PEM sur une ligne avec des "\n" littéraux
    this.publicKey = config
      .get<string>('AUTH_JWT_PUBLIC_KEY')
      ?.replace(/\\n/g, '\n');

    if (!this.publicKey) {
      this.logger.warn(
        'AUTH_JWT_PUBLIC_KEY absente : les routes authentifiées refuseront toutes les requêtes (401).',
      );
    }
  }

  async verify(token: string): Promise<AuthenticatedUser> {
    if (!this.publicKey) {
      throw new UnauthorizedException();
    }

    let payload: { sub?: unknown; role?: unknown; restaurantIds?: unknown };
    try {
      payload = await this.jwt.verifyAsync(token, {
        publicKey: this.publicKey,
        algorithms: ['RS256'],
      });
    } catch {
      throw new UnauthorizedException();
    }

    const { sub, role, restaurantIds = [] } = payload;
    if (
      typeof sub !== 'string' ||
      !isUUID(sub) ||
      !Object.values(UserRole).includes(role as UserRole) ||
      !isUuidList(restaurantIds)
    ) {
      throw new UnauthorizedException();
    }

    return {
      id: sub,
      role: role as UserRole,
      restaurantIds: [...new Set(restaurantIds)],
    };
  }
}

function isUuidList(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.every((item) => typeof item === 'string' && isUUID(item))
  );
}
