import { requestedDeliveryAtError } from './delivery-slot';

const NOW = new Date('2026-11-18T10:07:00Z');

describe('requestedDeliveryAtError', () => {
  it.each([
    '2026-11-18T11:00:00Z',
    '2026-11-18T12:15:00+01:00',
    '2026-11-18T10:15:00Z',
    // Limite incluse : 7 jours exactement
    '2026-11-25T10:00:00Z',
  ])('accepte un début de créneau à venir : %s', (value) => {
    expect(requestedDeliveryAtError(new Date(value), NOW)).toBeNull();
  });

  it.each([
    '2026-11-18T11:05:00Z',
    '2026-11-18T11:00:30Z',
    '2026-11-18T11:00:00.500Z',
  ])('refuse une heure qui n’est pas un début de créneau : %s', (value) => {
    expect(requestedDeliveryAtError(new Date(value), NOW)).toMatch(
      /début de créneau/,
    );
  });

  it('refuse une heure passée', () => {
    expect(
      requestedDeliveryAtError(new Date('2026-11-18T10:00:00Z'), NOW),
    ).toMatch(/futur/);
  });

  it('refuse une heure au-delà de 7 jours', () => {
    expect(
      requestedDeliveryAtError(new Date('2026-11-25T10:15:00Z'), NOW),
    ).toMatch(/7 prochains jours/);
  });

  it('refuse une date invalide', () => {
    expect(requestedDeliveryAtError(new Date('pas une date'), NOW)).toMatch(
      /date valide/,
    );
  });
});
