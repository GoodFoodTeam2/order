import {
  INestApplication,
  ValidationPipe,
  VersioningType,
} from '@nestjs/common';
import { requestLogger } from './common/request-logger.middleware';

/**
 * Configuration HTTP commune à l'application et aux tests e2e,
 * pour que les tests passent par exactement les mêmes règles.
 */
export function configureApp(app: INestApplication): void {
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
