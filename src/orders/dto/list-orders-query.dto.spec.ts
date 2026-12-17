import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { OrderStatus } from '../order-status';
import {
  DEFAULT_PAGE_SIZE,
  ListOrdersQueryDto,
  MAX_PAGE_SIZE,
} from './list-orders-query.dto';

/** Reproduit le ValidationPipe global : paramètres de requête en chaînes, convertis. */
async function parse(query: Record<string, unknown>) {
  const dto = plainToInstance(ListOrdersQueryDto, query);
  const errors = await validate(dto, {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  return { dto, errors: errors.map((error) => error.property) };
}

describe('ListOrdersQueryDto', () => {
  it('applique la première page et la taille par défaut', async () => {
    const { dto, errors } = await parse({});

    expect(errors).toEqual([]);
    expect(dto).toMatchObject({ page: 1, limit: DEFAULT_PAGE_SIZE });
    expect(dto.status).toBeUndefined();
  });

  it('convertit la pagination reçue en chaînes', async () => {
    const { dto, errors } = await parse({ page: '3', limit: '50' });

    expect(errors).toEqual([]);
    expect(dto).toMatchObject({ page: 3, limit: 50 });
  });

  it('accepte un statut seul ou répété', async () => {
    const single = await parse({ status: 'paid' });
    const repeated = await parse({ status: ['paid', 'preparing'] });

    expect(single.errors).toEqual([]);
    expect(single.dto.status).toEqual([OrderStatus.PAID]);
    expect(repeated.errors).toEqual([]);
    expect(repeated.dto.status).toEqual([
      OrderStatus.PAID,
      OrderStatus.PREPARING,
    ]);
  });

  it.each([
    ['une page nulle', { page: '0' }, 'page'],
    ['une page non entière', { page: '1.5' }, 'page'],
    ['une page non numérique', { page: 'deux' }, 'page'],
    ['une taille nulle', { limit: '0' }, 'limit'],
    ['une taille trop grande', { limit: String(MAX_PAGE_SIZE + 1) }, 'limit'],
    ['un statut inconnu', { status: 'shipped' }, 'status'],
    ['un paramètre inconnu', { customerId: 'autre-client' }, 'customerId'],
  ])('refuse %s', async (_case, query, property) => {
    const { errors } = await parse(query);

    expect(errors).toEqual([property]);
  });
});
