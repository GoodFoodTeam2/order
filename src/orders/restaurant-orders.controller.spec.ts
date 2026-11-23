import { Reflector } from '@nestjs/core';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { ROLES_KEY } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RestaurantAccessGuard } from '../auth/guards/restaurant-access.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { UserRole } from '../auth/user-role.enum';
import { OrderStatus } from './order-status';
import { OrdersService } from './orders.service';
import { RestaurantOrdersController } from './restaurant-orders.controller';
import { ActorType } from './schemas/order-audit-log.schema';

const RESTAURANT = '01a181e3-dd40-7f7a-b7c4-000000000001';
const ORDER = '01a181f2-eeee-7000-8000-000000000001';
const META = { ipAddress: '203.0.113.9', userAgent: 'admin-web' };

describe('RestaurantOrdersController', () => {
  const service = {
    listForRestaurant: jest.fn(),
    findForRestaurant: jest.fn(),
    updatePreparationStatus: jest.fn(),
  };
  const controller = new RestaurantOrdersController(
    service as unknown as OrdersService,
  );

  beforeEach(() => jest.resetAllMocks());

  it('protège toutes les routes : jeton, rôle franchisé ou admin, restaurant', () => {
    const reflector = new Reflector();

    expect(
      reflector.get<unknown[]>(GUARDS_METADATA, RestaurantOrdersController),
    ).toEqual([JwtAuthGuard, RolesGuard, RestaurantAccessGuard]);
    expect(
      reflector.get<UserRole[]>(ROLES_KEY, RestaurantOrdersController),
    ).toEqual([UserRole.FRANCHISEE, UserRole.ADMIN]);
  });

  it('liste les commandes du restaurant demandé', async () => {
    const query = { page: 2, limit: 10, status: [OrderStatus.PAID] };
    service.listForRestaurant.mockResolvedValue({ items: [] });

    await expect(controller.list(RESTAURANT, query)).resolves.toEqual({
      items: [],
    });
    expect(service.listForRestaurant).toHaveBeenCalledWith(RESTAURANT, query);
  });

  it('renvoie le détail d’une commande du restaurant', async () => {
    service.findForRestaurant.mockResolvedValue({ id: ORDER });

    await expect(controller.findOne(RESTAURANT, ORDER)).resolves.toEqual({
      id: ORDER,
    });
    expect(service.findForRestaurant).toHaveBeenCalledWith(RESTAURANT, ORDER);
  });

  it.each([
    [UserRole.FRANCHISEE, ActorType.FRANCHISEE],
    [UserRole.ADMIN, ActorType.ADMIN],
  ])(
    'trace le changement de statut au nom de l’utilisateur (%s)',
    async (role, actorType) => {
      const user = { id: 'user-1', role, restaurantIds: [RESTAURANT] };
      service.updatePreparationStatus.mockResolvedValue({ id: ORDER });

      await controller.updateStatus(
        user,
        RESTAURANT,
        ORDER,
        { status: OrderStatus.PREPARING },
        META,
      );

      expect(service.updatePreparationStatus).toHaveBeenCalledWith(
        RESTAURANT,
        ORDER,
        OrderStatus.PREPARING,
        { type: actorType, id: 'user-1' },
        META,
      );
    },
  );
});
