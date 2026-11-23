import { INestApplication } from '@nestjs/common';
import { Test, TestingModuleBuilder } from '@nestjs/testing';
import { App } from 'supertest/types';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';

/**
 * Démarre l'application complète (base de données incluse) avec la même
 * configuration HTTP qu'en production. Les tests e2e nécessitent la base
 * Docker lancée (`docker compose up -d mongo`).
 * `override` permet de remplacer un service externe (Catalogue...) par un double de test.
 */
export async function createTestApp(
  override?: (builder: TestingModuleBuilder) => TestingModuleBuilder,
): Promise<INestApplication<App>> {
  const builder = Test.createTestingModule({ imports: [AppModule] });
  const moduleFixture = await (
    override ? override(builder) : builder
  ).compile();

  const app = moduleFixture.createNestApplication<INestApplication<App>>();
  configureApp(app);
  await app.init();
  return app;
}
