import { uuidv7 } from '../common/uuid-v7';
import { readCompletedDelivery } from './delivery-events.consumer';

describe('Événement de remise au client', () => {
  const data = {
    orderId: uuidv7(),
    restaurantId: uuidv7(),
    customerId: uuidv7(),
    to: 'delivered',
    changedAt: '2026-12-10T12:05:00Z',
  };

  function message(payload = data, source = 'delivery-service') {
    return Buffer.from(
      JSON.stringify({
        type: 'delivery.status_changed',
        version: 1,
        source,
        data: payload,
      }),
    );
  }

  it('lit le périmètre et la date de remise issus du service Livraison', () => {
    expect(readCompletedDelivery(message())).toEqual({
      orderId: data.orderId,
      restaurantId: data.restaurantId,
      customerId: data.customerId,
      changedAt: new Date(data.changedAt),
    });
  });

  it('ignore les étapes avant la remise', () => {
    expect(
      readCompletedDelivery(message({ ...data, to: 'in_delivery' })),
    ).toBeNull();
  });

  it('refuse une date invalide ou un autre producteur', () => {
    expect(() =>
      readCompletedDelivery(message({ ...data, changedAt: '' })),
    ).toThrow();
    expect(() =>
      readCompletedDelivery(message(data, 'order-service')),
    ).toThrow();
  });
});
