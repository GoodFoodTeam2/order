import { AuthenticatedUser, UserRole } from './user-role.enum';

/**
 * Un administrateur accède à tous les restaurants ; un franchisé uniquement à ceux
 * listés dans son jeton ; un client à aucun.
 */
export function canAccessRestaurant(
  user: AuthenticatedUser,
  restaurantId: string,
): boolean {
  switch (user.role) {
    case UserRole.ADMIN:
      return true;
    case UserRole.FRANCHISEE:
      return user.restaurantIds.includes(restaurantId);
    default:
      return false;
  }
}
