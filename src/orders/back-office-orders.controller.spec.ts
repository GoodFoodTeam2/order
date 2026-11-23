import { ConflictException } from '@nestjs/common';
import { UserRole } from '../auth/user-role.enum';
import { BackOfficeOrdersController } from './back-office-orders.controller';
import { OrderStatus } from './order-status';
import { OrdersService } from './orders.service';
import { ActorType } from './schemas/order-audit-log.schema';

const ADMIN = {
  id: '01a181e3-dd42-7000-8000-000000000001',
  role: UserRole.ADMIN,
  restaurantIds: [],
};
const ORDER = '01a181f2-eeee-7000-8000-000000000001';
const META = { ipAddress: null, userAgent: null };

describe('BackOfficeOrdersController', () => {
  const service = {
    assertCancellableWithoutRefund: jest.fn(),
    changeStatus: jest.fn(),
  };
  const controller = new BackOfficeOrdersController(
    service as unknown as OrdersService,
  );

  beforeEach(() => jest.resetAllMocks());

  it('change le statut au nom de l’administrateur', async () => {
    service.changeStatus.mockResolvedValue({ id: ORDER });

    await controller.updateStatus(
      ADMIN,
      ORDER,
      { status: OrderStatus.PREPARING },
      META,
    );

    expect(service.assertCancellableWithoutRefund).not.toHaveBeenCalled();
    expect(service.changeStatus).toHaveBeenCalledWith(
      ORDER,
      OrderStatus.PREPARING,
      { type: ActorType.ADMIN, id: ADMIN.id },
      META,
    );
  });

  it('vérifie qu’une annulation ne nécessite pas de remboursement', async () => {
    service.assertCancellableWithoutRefund.mockRejectedValue(
      new ConflictException(),
    );

    await expect(
      controller.updateStatus(
        ADMIN,
        ORDER,
        { status: OrderStatus.CANCELLED },
        META,
      ),
    ).rejects.toThrow(ConflictException);
    expect(service.changeStatus).not.toHaveBeenCalled();
  });
});
