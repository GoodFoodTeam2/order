// PROVISOIRE : noms de rôles supposés, à aligner avec le microservice Auth.
export enum UserRole {
  ADMIN = 'admin',
  FRANCHISEE = 'franchisee',
  CLIENT = 'client',
}

export interface AuthenticatedUser {
  id: string;
  role: UserRole;
}
