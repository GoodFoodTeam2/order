import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { createTestApp } from './utils/create-test-app';

describe('Santé (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /v1/health répond 200 sans authentification quand la base répond', () => {
    return request(app.getHttpServer())
      .get('/v1/health')
      .expect(200)
      .expect({ status: 'up', database: 'up' });
  });

  it('n’expose aucune route hors /v1 (règle de Kong)', () => {
    return request(app.getHttpServer()).get('/').expect(404);
  });
});
