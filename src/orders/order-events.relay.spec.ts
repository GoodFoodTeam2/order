import { ConfigService } from '@nestjs/config';
import { Model } from 'mongoose';
import { createInMemoryModel } from '../../test/utils/in-memory-model';
import { EventEnvelope } from '../messaging/event-envelope';
import { EventBusPublisher } from '../messaging/event-bus.publisher';
import { OrderEventsRelay } from './order-events.relay';
import { OrderEvent, OrderEventSchema } from './schemas/order-event.schema';

const ORDER_ID = '01a181f2-aaaa-7000-8000-000000000001';

describe('OrderEventsRelay', () => {
  let model: Model<OrderEvent>;
  let all: () => Record<string, unknown>[];
  let published: EventEnvelope[];
  let publish: jest.Mock<Promise<void>, [EventEnvelope]>;
  let relay: OrderEventsRelay;

  beforeEach(() => {
    const store = createInMemoryModel<OrderEvent>(
      OrderEvent.name,
      OrderEventSchema,
    );
    model = store.model;
    all = store.all;
    published = [];
    publish = jest.fn((event: EventEnvelope) => {
      published.push(event);
      return Promise.resolve();
    });
    relay = new OrderEventsRelay(
      model,
      { publish, isConfigured: true } as unknown as EventBusPublisher,
      { get: () => undefined } as unknown as ConfigService,
    );
  });

  afterEach(() => jest.restoreAllMocks());

  const record = (type: string, occurredAt: string) =>
    model.create({
      orderId: ORDER_ID,
      type,
      payload: { orderId: ORDER_ID },
      occurredAt: new Date(occurredAt),
    });

  it('publie les événements en attente dans l’ordre et les marque publiés', async () => {
    await record('order.status_changed', '2026-11-11T10:00:02Z');
    await record('order.created', '2026-11-11T10:00:01Z');

    await expect(relay.publishPending()).resolves.toBe(2);

    expect(published.map((event) => event.type)).toEqual([
      'order.created',
      'order.status_changed',
    ]);
    expect(published[0]).toMatchObject({
      version: 1,
      source: 'order-service',
      occurredAt: '2026-11-11T10:00:01.000Z',
      data: { orderId: ORDER_ID },
    });
    expect(all().every((event) => event.publishedAt instanceof Date)).toBe(
      true,
    );

    // Rien à republier
    await expect(relay.publishPending()).resolves.toBe(0);
    expect(publish).toHaveBeenCalledTimes(2);
  });

  it('garde l’événement en attente si RabbitMQ est indisponible, puis le republie', async () => {
    await record('order.created', '2026-11-11T10:00:01Z');
    publish.mockRejectedValueOnce(new Error('connexion refusée'));
    const start = new Date('2026-11-11T10:00:05Z');

    await expect(relay.publishPending(() => start)).resolves.toBe(0);
    expect(all()[0]).toMatchObject({
      publishedAt: null,
      publishAttempts: 1,
      lastError: 'connexion refusée',
    });

    // Avant la fin du délai de nouvelle tentative : pas de nouvel essai
    await expect(relay.publishPending(() => start)).resolves.toBe(0);
    expect(publish).toHaveBeenCalledTimes(1);

    const later = new Date(start.getTime() + 60_000);
    await expect(relay.publishPending(() => later)).resolves.toBe(1);
    expect(all()[0].publishedAt).toEqual(later);
  });

  it('ignore un événement réservé par une autre instance', async () => {
    const event = await record('order.created', '2026-11-11T10:00:01Z');
    await model
      .updateOne(
        { _id: event._id },
        { $set: { lockedUntil: new Date('2026-11-11T10:01:00Z') } },
      )
      .exec();

    await expect(
      relay.publishPending(() => new Date('2026-11-11T10:00:30Z')),
    ).resolves.toBe(0);
    expect(publish).not.toHaveBeenCalled();
  });
});
