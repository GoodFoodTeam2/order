import { INestApplication, Logger } from '@nestjs/common';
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

  it('journalise la requête avec l’identifiant posé par Kong', async () => {
    const log = jest.spyOn(Logger.prototype, 'log');

    await request(app.getHttpServer())
      .get('/v1/health')
      .set('X-Kong-Request-Id', 'e2e-kong-request-1')
      .expect(200);

    expect(log).toHaveBeenCalledWith(
      expect.stringMatching(
        /^GET \/v1\/health 200 .*request_id=e2e-kong-request-1$/,
      ),
    );
    log.mockRestore();
  });

  it('n’envoie aucun en-tête CORS : Kong s’en charge', async () => {
    const response = await request(app.getHttpServer())
      .get('/v1/health')
      .set('Origin', 'http://localhost:5173')
      .expect(200);

    expect(response.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('n’expose aucune route hors /v1 (règle de Kong)', () => {
    return request(app.getHttpServer()).get('/').expect(404);
  });
});
