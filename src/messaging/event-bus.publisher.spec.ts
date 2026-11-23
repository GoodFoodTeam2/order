import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter } from 'node:events';
import { connect } from 'amqp-connection-manager';
import { EventEnvelope } from './event-envelope';
import { EventBusPublisher } from './event-bus.publisher';

jest.mock('amqp-connection-manager', () => ({ connect: jest.fn() }));

const EVENT: EventEnvelope = {
  id: '01a1ca00-0000-7000-8000-0000000000aa',
  type: 'order.created',
  version: 1,
  occurredAt: '2026-11-11T10:00:00.000Z',
  source: 'order-service',
  data: { orderId: 'o-1' },
};

function createPublisher(values: Record<string, string>) {
  return new EventBusPublisher({
    get: (key: string) => values[key],
  } as unknown as ConfigService);
}

describe('EventBusPublisher', () => {
  // Le ChannelWrapper réel est un EventEmitter
  const channel = Object.assign(new EventEmitter(), {
    publish: jest.fn(),
    close: jest.fn(),
  });
  const connection = {
    on: jest.fn(),
    createChannel: jest.fn(() => channel),
    close: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    channel.removeAllListeners();
    (connect as jest.Mock).mockReturnValue(connection);
    channel.publish.mockResolvedValue(true);
  });

  it('publie un message persistant sur l’exchange topic, routé par type', async () => {
    const publisher = createPublisher({
      EVENT_BUS_URL: 'amqp://rabbitmq:5672',
    });
    publisher.onModuleInit();

    await publisher.publish(EVENT);

    expect(connect).toHaveBeenCalledWith(['amqp://rabbitmq:5672']);
    expect(connection.createChannel).toHaveBeenCalledWith(
      expect.objectContaining({ confirm: true }),
    );
    const [exchange, routingKey, body, options] = channel.publish.mock
      .calls[0] as [string, string, Buffer, Record<string, unknown>];
    expect(exchange).toBe('goodfood.events');
    expect(routingKey).toBe('order.created');
    expect(JSON.parse(body.toString())).toEqual(EVENT);
    expect(options).toMatchObject({
      persistent: true,
      contentType: 'application/json',
      messageId: EVENT.id,
      type: 'order.created',
    });
  });

  it('journalise une erreur du canal au lieu de la laisser remonter', () => {
    const warn = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    const publisher = createPublisher({
      EVENT_BUS_URL: 'amqp://rabbitmq:5672',
    });
    publisher.onModuleInit();

    expect(() =>
      channel.emit(
        'error',
        new Error('Channel ended, no reply will be forthcoming'),
      ),
    ).not.toThrow();
    expect(warn).toHaveBeenCalledWith(
      'Canal RabbitMQ en erreur : Channel ended, no reply will be forthcoming',
    );
    warn.mockRestore();
  });

  it('utilise l’exchange configuré', async () => {
    const publisher = createPublisher({
      EVENT_BUS_URL: 'amqp://rabbitmq:5672',
      EVENT_BUS_EXCHANGE: 'goodfood.test',
    });
    publisher.onModuleInit();

    await publisher.publish(EVENT);

    const [exchange] = channel.publish.mock.calls[0] as [string];
    expect(exchange).toBe('goodfood.test');
  });

  it('déclare l’exchange topic durable à chaque (re)connexion du canal', async () => {
    createPublisher({ EVENT_BUS_URL: 'amqp://rabbitmq:5672' }).onModuleInit();
    const [{ setup }] = connection.createChannel.mock.calls[0] as unknown as [
      { setup: (channel: { assertExchange: jest.Mock }) => Promise<unknown> },
    ];
    const amqpChannel = { assertExchange: jest.fn().mockResolvedValue({}) };

    await setup(amqpChannel);

    expect(amqpChannel.assertExchange).toHaveBeenCalledWith(
      'goodfood.events',
      'topic',
      { durable: true },
    );
  });

  it('journalise la connexion et les coupures', () => {
    const log = jest
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);
    const warn = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    createPublisher({ EVENT_BUS_URL: 'amqp://rabbitmq:5672' }).onModuleInit();
    const handlers = Object.fromEntries(
      connection.on.mock.calls as [string, (arg?: unknown) => void][],
    );

    handlers.connect();
    handlers.disconnect({ err: new Error('ECONNRESET') });
    handlers.disconnect({});

    expect(log).toHaveBeenCalledWith('Connecté à RabbitMQ');
    expect(warn).toHaveBeenCalledWith('Déconnecté de RabbitMQ : ECONNRESET');
    expect(warn).toHaveBeenCalledWith('Déconnecté de RabbitMQ : inconnu');
    log.mockRestore();
    warn.mockRestore();
  });

  it('ferme le canal puis la connexion à l’arrêt du service', async () => {
    const publisher = createPublisher({
      EVENT_BUS_URL: 'amqp://rabbitmq:5672',
    });
    publisher.onModuleInit();

    await publisher.onModuleDestroy();

    expect(channel.close).toHaveBeenCalledTimes(1);
    expect(connection.close).toHaveBeenCalledTimes(1);
    expect(channel.close.mock.invocationCallOrder[0]).toBeLessThan(
      connection.close.mock.invocationCallOrder[0],
    );
  });

  it('sans EVENT_BUS_URL, s’arrête sans rien fermer', async () => {
    const publisher = createPublisher({});
    publisher.onModuleInit();

    await expect(publisher.onModuleDestroy()).resolves.toBeUndefined();
    expect(connection.close).not.toHaveBeenCalled();
  });

  it('sans EVENT_BUS_URL, ne se connecte pas et refuse de publier', async () => {
    const publisher = createPublisher({});
    publisher.onModuleInit();

    expect(connect).not.toHaveBeenCalled();
    expect(publisher.isConfigured).toBe(false);
    await expect(publisher.publish(EVENT)).rejects.toThrow(/non configuré/);
  });
});
