// Rôles de la Commande ; leur nom dans le jeton de l'Auth est dans `auth-token.ts`.
export enum UserRole {
  ADMIN = 'admin',
  FRANCHISEE = 'franchisee',
  CLIENT = 'client',
}

export interface AuthenticatedUser {
  id: string;
  role: UserRole;
  /**
   * Restaurants accessibles : celui du claim `restaurant_id` du jeton pour un franchisé, vide
   * sinon.
   */
  restaurantIds: string[];
}
