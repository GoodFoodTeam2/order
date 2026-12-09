import { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

export const SWAGGER_PATH = 'docs';

export function setupSwagger(app: INestApplication): void {
  const config = new DocumentBuilder()
    .setTitle('GoodFood — Commande')
    .setDescription(
      [
        'Panier, validation des commandes et paiement en ligne.',
        '',
        '**Authentification** : jeton du microservice Auth (JWT HS256 signé avec la clé partagée ' +
          '`JWT_SIGNING_KEY`, claims `sub`, `role` et, pour un franchisé, `restaurant_id`). ' +
          'En développement : `npm run auth:dev-token` puis bouton **Authorize**.',
      ].join('\n'),
    )
    .setVersion('1')
    .addBearerAuth({
      type: 'http',
      scheme: 'bearer',
      bearerFormat: 'JWT',
      description: 'Jeton du service Auth (JWT HS256)',
    })
    .build();

  SwaggerModule.setup(SWAGGER_PATH, app, () =>
    SwaggerModule.createDocument(app, config),
  );
}
