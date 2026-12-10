import { buildMongooseOptions } from './database.config';

describe('buildMongooseOptions', () => {
  it('abandonne la recherche du serveur MongoDB avant le délai de Kong', () => {
    expect(buildMongooseOptions({}).serverSelectionTimeoutMS).toBe(5000);
  });

  it('utilise MONGO_URI si elle est définie', () => {
    expect(
      buildMongooseOptions({ MONGO_URI: 'mongodb://mongo:27017/order' }).uri,
    ).toBe('mongodb://mongo:27017/order');
  });
});
