import { Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import { EventEmitter } from 'node:events';
import { requestIdOf, requestLogger } from './request-logger.middleware';

function fakeRequest(headers: Record<string, string> = {}): Request {
  return {
    method: 'POST',
    originalUrl: '/v1/orders?page=2',
    get: (name: string) => headers[name.toLowerCase()],
  } as unknown as Request;
}

function fakeResponse(statusCode: number) {
  return Object.assign(new EventEmitter(), { statusCode });
}

describe('requestLogger', () => {
  const logger = { log: jest.fn(), warn: jest.fn(), error: jest.fn() };
  const middleware = requestLogger(logger as unknown as Logger);

  beforeEach(() => jest.clearAllMocks());

  function handle(statusCode: number, headers?: Record<string, string>) {
    const response = fakeResponse(statusCode);
    const next = jest.fn();
    middleware(fakeRequest(headers), response as unknown as Response, next);
    return { response, next };
  }

  it('journalise la requête terminée avec l’identifiant Kong', () => {
    const { response, next } = handle(201, {
      'x-kong-request-id': 'a3f1c2d4e5b6a7980123456789abcdef',
    });

    expect(next).toHaveBeenCalledTimes(1);
    // Rien n'est écrit avant la fin de la réponse
    expect(logger.log).not.toHaveBeenCalled();
    response.emit('finish');

    expect(logger.log).toHaveBeenCalledWith(
      expect.stringMatching(
        /^POST \/v1\/orders\?page=2 201 \d+\.\dms request_id=a3f1c2d4e5b6a7980123456789abcdef$/,
      ),
    );
  });

  it('écrit « - » pour une requête qui n’est pas passée par Kong', () => {
    handle(200).response.emit('finish');

    expect(logger.log).toHaveBeenCalledWith(
      expect.stringMatching(/ request_id=-$/),
    );
  });

  it('journalise les erreurs client en avertissement', () => {
    handle(404).response.emit('finish');

    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.log).not.toHaveBeenCalled();
  });

  it('journalise les erreurs serveur en erreur', () => {
    handle(503).response.emit('finish');

    expect(logger.error).toHaveBeenCalledTimes(1);
  });
});

describe('requestIdOf', () => {
  it('reprend l’identifiant posé par Kong', () => {
    expect(
      requestIdOf(fakeRequest({ 'x-kong-request-id': 'abc-123_x.y' })),
    ).toBe('abc-123_x.y');
  });

  it.each([
    ['un retour à la ligne (injection de log)', 'abc\nPOST /v1/forged 200'],
    ['des espaces', 'abc def'],
    ['une valeur trop longue', 'a'.repeat(129)],
    ['une valeur vide', ''],
  ])('ignore un identifiant contenant %s', (_case, value) => {
    expect(requestIdOf(fakeRequest({ 'x-kong-request-id': value }))).toBe('-');
  });
});
