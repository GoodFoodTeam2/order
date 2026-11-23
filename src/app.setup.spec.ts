import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { configureApp } from './app.setup';

function fakeApp(env: Record<string, string>) {
  const express = { set: jest.fn() };
  const app = {
    getHttpAdapter: () => ({ getInstance: () => express }),
    get: (token: unknown) =>
      token === ConfigService ? { get: (key: string) => env[key] } : undefined,
    use: jest.fn(),
    enableVersioning: jest.fn(),
    useGlobalPipes: jest.fn(),
    enableCors: jest.fn(),
  };
  return { app, express };
}

describe('configureApp', () => {
  it('fait confiance au proxy configuré dans TRUST_PROXY', () => {
    const { app, express } = fakeApp({ TRUST_PROXY: '1' });

    configureApp(app as unknown as INestApplication);

    expect(express.set).toHaveBeenCalledWith('trust proxy', 1);
  });

  it('ne fait confiance à aucun proxy par défaut', () => {
    const { app, express } = fakeApp({});

    configureApp(app as unknown as INestApplication);

    expect(express.set).toHaveBeenCalledWith('trust proxy', false);
  });

  it('journalise les requêtes, valide les entrées et n’active pas CORS (géré par Kong)', () => {
    const { app } = fakeApp({});

    configureApp(app as unknown as INestApplication);

    expect(app.use).toHaveBeenCalledTimes(1);
    expect(app.useGlobalPipes).toHaveBeenCalledWith(expect.any(ValidationPipe));
    expect(app.enableCors).not.toHaveBeenCalled();
  });
});
