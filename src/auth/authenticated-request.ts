import { Request } from 'express';
import { AuthenticatedUser } from './user-role.enum';

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}
