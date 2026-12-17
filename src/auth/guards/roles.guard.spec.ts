import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthenticatedUser, UserRole } from '../user-role.enum';
import { RolesGuard } from './roles.guard';

function contextFor(user?: AuthenticatedUser): ExecutionContext {
  return {
    getHandler: () => undefined,
    getClass: () => undefined,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext;
}

describe('RolesGuard', () => {
  const reflector = new Reflector();
  const guard = new RolesGuard(reflector);
  const user = (role: UserRole) => ({ id: 'user-1', role, restaurantIds: [] });

  beforeEach(() => {
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockReturnValue([UserRole.ADMIN, UserRole.FRANCHISEE]);
  });

  it.each([UserRole.ADMIN, UserRole.FRANCHISEE])(
    'laisse passer le rôle %s',
    (role) => {
      expect(guard.canActivate(contextFor(user(role)))).toBe(true);
    },
  );

  it('refuse un client', () => {
    expect(() => guard.canActivate(contextFor(user(UserRole.CLIENT)))).toThrow(
      ForbiddenException,
    );
  });

  it('refuse une requête sans utilisateur', () => {
    expect(() => guard.canActivate(contextFor())).toThrow(ForbiddenException);
  });

  it('laisse passer quand aucun rôle n’est exigé', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(undefined);

    expect(guard.canActivate(contextFor())).toBe(true);
  });
});
