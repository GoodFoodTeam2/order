import { ServiceUnavailableException } from '@nestjs/common';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';

describe('HealthController', () => {
  const service = { check: jest.fn() };
  const controller = new HealthController(service as unknown as HealthService);

  it('renvoie l’état du service quand tout répond', async () => {
    service.check.mockResolvedValue({ status: 'up', database: 'up' });

    await expect(controller.check()).resolves.toEqual({
      status: 'up',
      database: 'up',
    });
  });

  it('renvoie 503 au format d’erreur commun si la base est injoignable', async () => {
    service.check.mockResolvedValue({ status: 'down', database: 'down' });

    const error = await controller.check().catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ServiceUnavailableException);
    expect((error as ServiceUnavailableException).getResponse()).toEqual({
      statusCode: 503,
      message: 'Base de données injoignable',
      error: 'Service Unavailable',
    });
  });
});
