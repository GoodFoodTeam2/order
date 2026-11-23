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
        '**Authentification provisoire**, identique au Catalogue : en attente de validation de la méthode côté ' +
          'microservice Auth, les routes vérifient un jeton JWT (RS256, claims `sub` et `role`). ' +
          'Ce fonctionnement risque de changer. En développement : `npm run auth:dev-token` puis bouton **Authorize**.',
      ].join('\n'),
    )
    .setVersion('1')
    .addBearerAuth({
      type: 'http',
      scheme: 'bearer',
      bearerFormat: 'JWT',
      description: 'Jeton du service Auth (provisoire)',
    })
    .build();

  SwaggerModule.setup(SWAGGER_PATH, app, () =>
    SwaggerModule.createDocument(app, config),
  );
}
