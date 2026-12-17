import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { isUUID } from 'class-validator';
import {
  CLOCK_TOLERANCE_SECONDS,
  DEFAULT_JWT_AUDIENCE,
  DEFAULT_JWT_ISSUER,
  roleFromToken,
} from './auth-token';
import { AuthenticatedUser, UserRole } from './user-role.enum';

/**
 * Vérification des jetons d'accès du microservice Auth : JWT HS256 signé avec la clé
 * partagée `JWT_SIGNING_KEY` (même valeur que dans l'Auth et Kong), `iss`, `aud`, `exp`
 * et `nbf` vérifiés. Kong vérifie déjà le jeton ; la Commande le vérifie quand même
 * (défense en profondeur) et applique les droits fins.
 */
@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly signingKey?: string;
  private readonly issuer: string;
  private readonly audience: string;

  constructor(
    private readonly jwt: JwtService,
    config: ConfigService,
  ) {
    this.signingKey = config.get<string>('JWT_SIGNING_KEY') || undefined;
    this.issuer = config.get<string>('JWT_ISSUER') || DEFAULT_JWT_ISSUER;
    this.audience = config.get<string>('JWT_AUDIENCE') || DEFAULT_JWT_AUDIENCE;

    if (!this.signingKey) {
      this.logger.warn(
        'JWT_SIGNING_KEY absente : les routes authentifiées refuseront toutes les requêtes (401).',
      );
    }
  }

  async verify(token: string): Promise<AuthenticatedUser> {
    if (!this.signingKey) {
      throw new UnauthorizedException();
    }

    let payload: { sub?: unknown; role?: unknown; restaurant_id?: unknown };
    try {
      payload = await this.jwt.verifyAsync(token, {
        secret: this.signingKey,
        algorithms: ['HS256'],
        issuer: this.issuer,
        audience: this.audience,
        clockTolerance: CLOCK_TOLERANCE_SECONDS,
      });
    } catch {
      throw new UnauthorizedException();
    }

    const { sub, restaurant_id: restaurantId } = payload;
    const role = roleFromToken(payload.role);
    if (typeof sub !== 'string' || !isUUID(sub) || !role) {
      throw new UnauthorizedException();
    }

    // L'Auth rattache un franchisé à un seul restaurant (claim `restaurant_id`).
    if (role !== UserRole.FRANCHISEE) {
      return { id: sub, role, restaurantIds: [] };
    }
    if (typeof restaurantId !== 'string' || !isUUID(restaurantId)) {
      throw new UnauthorizedException();
    }
    return { id: sub, role, restaurantIds: [restaurantId] };
  }
}
