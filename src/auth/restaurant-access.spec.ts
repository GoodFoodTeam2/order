import { canAccessRestaurant } from './restaurant-access';
import { UserRole } from './user-role.enum';

const RESTAURANT = '01a181e3-dd40-7f7a-b7c4-000000000001';
const OTHER_RESTAURANT = '01a181e3-dd40-7f7a-b7c4-000000000002';

const user = (role: UserRole, restaurantIds: string[] = []) => ({
  id: '01a181e3-dd40-7f7a-b7c4-3a8f6a2b5b04',
  role,
  restaurantIds,
});

describe('canAccessRestaurant', () => {
  it('donne accès à tous les restaurants à un administrateur', () => {
    expect(canAccessRestaurant(user(UserRole.ADMIN), RESTAURANT)).toBe(true);
  });

  it('donne accès à un franchisé aux restaurants de son jeton', () => {
    expect(
      canAccessRestaurant(user(UserRole.FRANCHISEE, [RESTAURANT]), RESTAURANT),
    ).toBe(true);
  });

  it('refuse à un franchisé un restaurant absent de son jeton', () => {
    expect(
      canAccessRestaurant(
        user(UserRole.FRANCHISEE, [RESTAURANT]),
        OTHER_RESTAURANT,
      ),
    ).toBe(false);
  });

  it('refuse à un franchisé sans restaurant', () => {
    expect(canAccessRestaurant(user(UserRole.FRANCHISEE), RESTAURANT)).toBe(
      false,
    );
  });

  it('refuse à un client, même avec des restaurants dans son jeton', () => {
    expect(
      canAccessRestaurant(user(UserRole.CLIENT, [RESTAURANT]), RESTAURANT),
    ).toBe(false);
  });
});
