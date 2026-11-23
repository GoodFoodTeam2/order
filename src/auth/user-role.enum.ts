// PROVISOIRE : noms de rôles supposés, à aligner avec le microservice Auth.
export enum UserRole {
  ADMIN = 'admin',
  FRANCHISEE = 'franchisee',
  CLIENT = 'client',
}

export interface AuthenticatedUser {
  id: string;
  role: UserRole;
  /**
   * Restaurants accessibles (claim `restaurantIds` du jeton, PROVISOIRE : nom à aligner
   * avec le microservice Auth, SCRUM-93). Renseigné pour un franchisé, vide sinon.
   */
  restaurantIds: string[];
}
