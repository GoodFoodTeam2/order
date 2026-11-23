import { Logger } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

/** Identifiant unique de la requête, posé par Kong et renvoyé au client (traçabilité, ENF-11). */
export const KONG_REQUEST_ID_HEADER = 'x-kong-request-id';

/** Valeur écrite quand la requête n'est pas passée par Kong (accès direct en développement). */
export const NO_REQUEST_ID = '-';

// Identifiant attendu : caractères sûrs uniquement, pour qu'un en-tête forgé
// n'injecte pas de fausses lignes dans les logs.
const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;

export function requestIdOf(request: Request): string {
  const value = request.get(KONG_REQUEST_ID_HEADER);
  return value && REQUEST_ID_PATTERN.test(value) ? value : NO_REQUEST_ID;
}

/**
 * Une ligne de log par requête terminée : méthode, chemin, statut, durée et identifiant
 * Kong, pour retrouver une requête dans le journal de Kong et dans celui du service.
 * Aucun en-tête n'est journalisé (jetons, cookies).
 */
export function requestLogger(logger = new Logger('HTTP')) {
  return (request: Request, response: Response, next: NextFunction): void => {
    const startedAt = process.hrtime.bigint();
    const requestId = requestIdOf(request);

    response.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
      const message =
        `${request.method} ${request.originalUrl} ${response.statusCode} ` +
        `${durationMs.toFixed(1)}ms request_id=${requestId}`;

      if (response.statusCode >= 500) {
        logger.error(message);
      } else if (response.statusCode >= 400) {
        logger.warn(message);
      } else {
        logger.log(message);
      }
    });
    next();
  };
}
