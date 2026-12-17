import { uuidv7 } from './uuid-v7';

const UUID_V7_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('uuidv7', () => {
  it('produit un UUID version 7 valide', () => {
    expect(uuidv7()).toMatch(UUID_V7_PATTERN);
  });

  it('encode le timestamp dans les 48 premiers bits', () => {
    const timestamp = Date.UTC(2026, 9, 28, 12, 0, 0);
    const prefix = uuidv7(timestamp).replace(/-/g, '').slice(0, 12);

    expect(parseInt(prefix, 16)).toBe(timestamp);
  });

  it('trie les identifiants par date de création', () => {
    const older = uuidv7(1_000_000_000_000);
    const newer = uuidv7(1_000_000_000_001);

    expect(older < newer).toBe(true);
  });

  it('génère des identifiants uniques', () => {
    const ids = new Set(Array.from({ length: 1000 }, () => uuidv7()));

    expect(ids.size).toBe(1000);
  });
});
