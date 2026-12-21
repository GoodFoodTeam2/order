import { ConfigService } from '@nestjs/config';
import { uuidv7 } from '../common/uuid-v7';
import { DeliveryEventsConsumer } from './delivery-events.consumer';
import { OrdersService } from './orders.service';

type Setup = (channel: unknown) => Promise<void>;

const mockClose = jest.fn().mockResolvedValue(undefined);
const mockChannelOn = jest.fn();
let mockSetup: Setup | undefined;

jest.mock('amqp-connection-manager', () => ({
  connect: jest.fn(() => ({
    createChannel: ({ setup }: { setup: Setup }) => {
      mockSetup = setup;
      return { on: mockChannelOn, close: mockClose };
    },
    close: mockClose,
  })),
}));

jest.mock('node:timers/promises', () => ({
  setTimeout: jest.fn().mockResolvedValue(undefined),
}));

const data = {
  orderId: uuidv7(),
  restaurantId: uuidv7(),
  customerId: uuidv7(),
  to: 'delivered',
  changedAt: '2026-12-10T12:05:00Z',
};

const content = (payload: Record<string, unknown> = data) =>
  Buffer.from(
    JSON.stringify({
      type: 'delivery.status_changed',
      version: 1,
      source: 'delivery-service',
      data: payload,
    }),
  );

describe('DeliveryEventsConsumer', () => {
  let markDelivered: jest.Mock;
  let consumer: DeliveryEventsConsumer;
  let channel: {
    assertExchange: jest.Mock;
    assertQueue: jest.Mock;
    bindQueue: jest.Mock;
    prefetch: jest.Mock;
    consume: jest.Mock;
    ack: jest.Mock;
    nack: jest.Mock;
  };

  const build = (url?: string) => {
    consumer = new DeliveryEventsConsumer(
      {
        get: (key: string) => (key === 'EVENT_BUS_URL' ? url : undefined),
      } as unknown as ConfigService,
      { markDelivered } as unknown as OrdersService,
    );
    consumer.onModuleInit();
  };

  async function deliver(body: Buffer): Promise<unknown> {
    await mockSetup!(channel);
    const [[, handler]] = channel.consume.mock.calls as [
      [string, (m: unknown) => void],
    ];
    const message = { content: body };
    handler(message);
    await new Promise((resolve) => setImmediate(resolve));
    return message;
  }

  beforeEach(() => {
    mockSetup = undefined;
    markDelivered = jest.fn().mockResolvedValue(undefined);
    channel = {
      assertExchange: jest.fn().mockResolvedValue(undefined),
      assertQueue: jest.fn().mockResolvedValue(undefined),
      bindQueue: jest.fn().mockResolvedValue(undefined),
      prefetch: jest.fn().mockResolvedValue(undefined),
      consume: jest.fn().mockResolvedValue(undefined),
      ack: jest.fn(),
      nack: jest.fn(),
    };
  });

  afterEach(() => jest.clearAllMocks());

  it('ne se connecte pas sans EVENT_BUS_URL', () => {
    build(undefined);
    expect(mockSetup).toBeUndefined();
  });

  it('déclare l’échange, la file et sa file de rebut', async () => {
    build('amqp://bus');
    await mockSetup!(channel);

    expect(channel.assertExchange).toHaveBeenCalledWith(
      'goodfood.events',
      'topic',
      { durable: true },
    );
    expect(channel.bindQueue).toHaveBeenCalledWith(
      'order.delivery-events',
      'goodfood.events',
      'delivery.status_changed',
    );
    expect(channel.prefetch).toHaveBeenCalledWith(1);
  });

  it('clôture la commande remise puis acquitte le message', async () => {
    build('amqp://bus');
    const message = await deliver(content());

    expect(markDelivered).toHaveBeenCalledWith(
      data.orderId,
      data.restaurantId,
      data.customerId,
      new Date(data.changedAt),
    );
    expect(channel.ack).toHaveBeenCalledWith(message);
  });

  it('acquitte sans clôturer une étape intermédiaire de livraison', async () => {
    build('amqp://bus');
    await deliver(content({ ...data, to: 'in_delivery' }));

    expect(markDelivered).not.toHaveBeenCalled();
    expect(channel.ack).toHaveBeenCalledTimes(1);
  });

  it('rejette vers la file de rebut un événement invalide', async () => {
    build('amqp://bus');
    const message = await deliver(content({ ...data, orderId: 'pas-un-id' }));

    expect(markDelivered).not.toHaveBeenCalled();
    expect(channel.nack).toHaveBeenCalledWith(message, false, false);
    expect(channel.ack).not.toHaveBeenCalled();
  });

  it('réessaie la clôture tant qu’elle échoue avant d’acquitter', async () => {
    markDelivered
      .mockRejectedValueOnce(new Error('base indisponible'))
      .mockRejectedValueOnce(new Error('base indisponible'))
      .mockResolvedValue(undefined);
    build('amqp://bus');
    await deliver(content());

    expect(markDelivered).toHaveBeenCalledTimes(3);
    expect(channel.ack).toHaveBeenCalledTimes(1);
  });

  it('n’acquitte pas un message en cours à l’arrêt du module', async () => {
    markDelivered.mockRejectedValue(new Error('base indisponible'));
    build('amqp://bus');
    const pending = deliver(content());
    await consumer.onModuleDestroy();
    await pending;

    expect(channel.ack).not.toHaveBeenCalled();
    expect(mockClose).toHaveBeenCalled();
  });

  it('signale sans lever l’erreur d’un canal fermé avant acquittement', async () => {
    channel.ack.mockImplementation(() => {
      throw new Error('Channel closed');
    });
    build('amqp://bus');

    await expect(deliver(content())).resolves.toBeDefined();
  });
});
