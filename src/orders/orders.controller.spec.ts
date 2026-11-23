import { UserRole } from '../auth/user-role.enum';
import { CreateOrderDto } from './dto/create-order.dto';
import { OrderStatus } from './order-status';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';

const CUSTOMER = {
  id: '01a181e3-dd40-7f7a-b7c4-3a8f6a2b5b04',
  role: UserRole.CLIENT,
  restaurantIds: [],
};
const ORDER = '01a181f2-eeee-7000-8000-000000000001';
const META = { ipAddress: '203.0.113.7', userAgent: 'jest' };

describe('OrdersController', () => {
  const service = {
    createFromCart: jest.fn(),
    listForCustomer: jest.fn(),
    findForCustomer: jest.fn(),
    cancelByCustomer: jest.fn(),
  };
  const controller = new OrdersController(service as unknown as OrdersService);

  beforeEach(() => jest.resetAllMocks());

  it('crée la commande du client connecté', async () => {
    const dto = { note: 'Sans oignons' } as CreateOrderDto;
    service.createFromCart.mockResolvedValue({ id: ORDER });

    await expect(controller.create(CUSTOMER, dto, META)).resolves.toEqual({
      id: ORDER,
    });
    expect(service.createFromCart).toHaveBeenCalledWith(CUSTOMER.id, dto, META);
  });

  it('limite l’historique au client connecté', async () => {
    const query = { page: 1, limit: 20, status: [OrderStatus.COMPLETED] };
    service.listForCustomer.mockResolvedValue({ items: [] });

    await expect(controller.list(CUSTOMER, query)).resolves.toEqual({
      items: [],
    });
    expect(service.listForCustomer).toHaveBeenCalledWith(CUSTOMER.id, query);
  });

  it('cherche le détail parmi les commandes du client', async () => {
    service.findForCustomer.mockResolvedValue({ id: ORDER });

    await controller.findOne(CUSTOMER, ORDER);

    expect(service.findForCustomer).toHaveBeenCalledWith(CUSTOMER.id, ORDER);
  });

  it('annule au nom du client', async () => {
    service.cancelByCustomer.mockResolvedValue({ id: ORDER });

    await controller.cancel(CUSTOMER, ORDER, META);

    expect(service.cancelByCustomer).toHaveBeenCalledWith(
      CUSTOMER.id,
      ORDER,
      META,
    );
  });
});
