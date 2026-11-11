import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { App } from 'supertest/types';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';

/**
 * Démarre l'application complète (base de données incluse) avec la même
 * configuration HTTP qu'en production. Les tests e2e nécessitent la base
 * Docker remplie par le seed (`docker compose exec api npm run seed`).
 */
export async function createTestApp(
  setup?: (app: INestApplication<App>) => void,
): Promise<INestApplication<App>> {
  const moduleFixture = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();

  const app = moduleFixture.createNestApplication<INestApplication<App>>();
  configureApp(app);
  setup?.(app);
  await app.init();
  return app;
}
