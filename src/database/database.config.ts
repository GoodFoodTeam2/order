import { MongooseModuleOptions } from '@nestjs/mongoose';

/**
 * Configuration MongoDB partagée par l'application et les tests e2e.
 */
export function buildMongooseOptions(
  env: NodeJS.ProcessEnv = process.env,
): MongooseModuleOptions {
  return {
    uri:
      env.MONGO_URI ??
      'mongodb://localhost:27018/order?replicaSet=rs0&directConnection=true',
    // Les index déclarés dans les schémas sont créés au démarrage (hors production)
    autoIndex: env.NODE_ENV !== 'production',
    // Base injoignable : échec en 5 s (30 s par défaut), avant le délai de Kong (15 s,
    // SCRUM-126), au lieu de garder la requête en attente.
    serverSelectionTimeoutMS: 5000,
  };
}
