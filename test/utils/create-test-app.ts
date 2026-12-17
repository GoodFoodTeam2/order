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
  // Prestataire de paiement simulé : aucun appel à Stripe pendant les tests
  process.env.PAYMENT_PROVIDER ??= 'fake';
  process.env.PAYMENT_WEBHOOK_SECRET ??= 'e2e-webhook-secret';
  const builder = Test.createTestingModule({ imports: [AppModule] });
  const moduleFixture = await (
    override ? override(builder) : builder
  ).compile();

  const app = moduleFixture.createNestApplication<INestApplication<App>>({
    rawBody: true,
  });
  configureApp(app);
  await app.init();
  return app;
}
