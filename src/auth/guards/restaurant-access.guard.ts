import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { AuthenticatedRequest } from '../authenticated-request';
import { canAccessRestaurant } from '../restaurant-access';

/** Paramètre de route qui porte le restaurant contrôlé. */
export const RESTAURANT_ID_PARAM = 'restaurantId';

/**
 * Refuse l'accès (403) aux données d'un restaurant dont l'utilisateur n'a pas la charge.
 * À placer après `JwtAuthGuard`, sur une route qui contient `:restaurantId`.
 */
@Injectable()
export class RestaurantAccessGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const restaurantId = request.params?.[RESTAURANT_ID_PARAM];

    if (
      !request.user ||
      typeof restaurantId !== 'string' ||
      !canAccessRestaurant(request.user, restaurantId)
    ) {
      throw new ForbiddenException(
        'Accès réservé aux restaurants dont vous avez la charge',
      );
    }
    return true;
  }
}
