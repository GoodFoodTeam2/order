import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { AuthenticatedUser, UserRole } from '../user-role.enum';
import { RestaurantAccessGuard } from './restaurant-access.guard';

const RESTAURANT = '01a181e3-dd40-7f7a-b7c4-000000000001';
const OTHER_RESTAURANT = '01a181e3-dd40-7f7a-b7c4-000000000002';

function contextFor(
  user: AuthenticatedUser | undefined,
  params: Record<string, string> = { restaurantId: RESTAURANT },
): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => ({ user, params }) }),
  } as unknown as ExecutionContext;
}

describe('RestaurantAccessGuard', () => {
  const guard = new RestaurantAccessGuard();
  const franchisee: AuthenticatedUser = {
    id: '01a181e3-dd40-7f7a-b7c4-3a8f6a2b5b04',
    role: UserRole.FRANCHISEE,
    restaurantIds: [RESTAURANT],
  };

  it('laisse passer le franchisé de ce restaurant', () => {
    expect(guard.canActivate(contextFor(franchisee))).toBe(true);
  });

  it('laisse passer un administrateur', () => {
    expect(
      guard.canActivate(
        contextFor({ ...franchisee, role: UserRole.ADMIN, restaurantIds: [] }),
      ),
    ).toBe(true);
  });

  it('refuse le franchisé d’un autre restaurant', () => {
    expect(() =>
      guard.canActivate(
        contextFor(franchisee, { restaurantId: OTHER_RESTAURANT }),
      ),
    ).toThrow(ForbiddenException);
  });

  it('refuse une requête sans utilisateur', () => {
    expect(() => guard.canActivate(contextFor(undefined))).toThrow(
      ForbiddenException,
    );
  });

  it('refuse une route sans restaurant', () => {
    expect(() => guard.canActivate(contextFor(franchisee, {}))).toThrow(
      ForbiddenException,
    );
  });
});
