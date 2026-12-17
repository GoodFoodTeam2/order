import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { setupSwagger } from './swagger';

async function bootstrap() {
  // Corps brut conservé : nécessaire à la vérification de signature des webhooks de paiement
  const app = await NestFactory.create(AppModule, { rawBody: true });
  configureApp(app);
  setupSwagger(app);
  // Arrêt propre (SIGTERM de Docker) : onModuleDestroy appelé, connexion à RabbitMQ et à
  // MongoDB fermées avant de quitter
  app.enableShutdownHooks();
  await app.listen(process.env.PORT ?? 3000);
}
void bootstrap();
