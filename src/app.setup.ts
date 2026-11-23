import {
  INestApplication,
  ValidationPipe,
  VersioningType,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Express } from 'express';
import { requestLogger } from './common/request-logger.middleware';
import { parseTrustProxy } from './common/trust-proxy';

/**
 * Configuration HTTP commune à l'application et aux tests e2e,
 * pour que les tests passent par exactement les mêmes règles.
 */
export function configureApp(app: INestApplication): void {
  // Derrière Kong : IP du client et protocole lus dans X-Forwarded-* (TRUST_PROXY)
  const express = app.getHttpAdapter().getInstance() as Express;
  express.set(
    'trust proxy',
    parseTrustProxy(app.get(ConfigService).get<string>('TRUST_PROXY')),
  );

  // Pas de CORS ici (enableCors) : Kong le gère. Le faire deux fois enverrait les
  // en-têtes en double, et le navigateur rejetterait la réponse.

  // Une ligne de log par requête, avec l'identifiant posé par Kong (X-Kong-Request-Id)
  app.use(requestLogger());

  // Routes versionnées dans l'URL : /v1/restaurants...
  app.enableVersioning({ type: VersioningType.URI });

  app.useGlobalPipes(
    new ValidationPipe({
      // Supprime les champs non déclarés dans les DTO et refuse la requête s'il y en a
      whitelist: true,
      forbidNonWhitelisted: true,
      // Convertit les paramètres (query, params) vers les types des DTO
      transform: true,
    }),
  );
}
