import {
  INestApplication,
  ValidationPipe,
  VersioningType,
} from '@nestjs/common';

/**
 * Configuration HTTP commune à l'application et aux tests e2e,
 * pour que les tests passent par exactement les mêmes règles.
 */
export function configureApp(app: INestApplication): void {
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
