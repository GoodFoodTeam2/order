import { connect, disconnect } from 'mongoose';
import {
  Promotion,
  PromotionSchema,
} from '../../promotions/schemas/promotion.schema';
import { buildMongooseOptions } from '../database.config';
import { SEED_PROMOTIONS } from './data/promotions';

/**
 * Données de développement : promotions de test. Rejouable (les promotions du seed
 * sont remplacées, les autres conservées). Refuse de tourner en production.
 */
async function seed(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Le seed ne doit pas être lancé en production');
  }

  const { uri } = buildMongooseOptions();
  const connection = await connect(uri!);
  const promotions = connection.model(Promotion.name, PromotionSchema);

  for (const promotion of SEED_PROMOTIONS) {
    await promotions.replaceOne(
      { _id: promotion._id },
      {
        ...promotion,
        startsAt: new Date('2026-01-01T00:00:00Z'),
        endsAt: null,
        isActive: true,
      },
      { upsert: true },
    );
  }
  console.log(`${SEED_PROMOTIONS.length} promotions enregistrées :`);
  for (const promotion of SEED_PROMOTIONS) {
    console.log(
      `  - ${promotion.code ?? '(automatique)'} : ${promotion.label}`,
    );
  }
}

seed()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => void disconnect());
