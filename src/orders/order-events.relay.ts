import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { EVENT_SOURCE, EventEnvelope } from '../messaging/event-envelope';
import { EventBusPublisher } from '../messaging/event-bus.publisher';
import { OrderEvent } from './schemas/order-event.schema';

const DEFAULT_INTERVAL_MS = 1000;
const BATCH_SIZE = 50;
/** Durée de réservation d'un événement par une instance pendant sa publication. */
const LOCK_MS = 30_000;
/** Délai maximal entre deux tentatives pour un événement en échec. */
const MAX_RETRY_DELAY_MS = 60_000;

export function toEnvelope(event: OrderEvent): EventEnvelope {
  return {
    id: event._id,
    type: event.type,
    version: event.version,
    occurredAt: new Date(event.occurredAt).toISOString(),
    source: EVENT_SOURCE,
    data: event.payload,
  };
}

/**
 * Publie sur RabbitMQ les événements en attente de `order_events` (outbox transactionnel).
 *
 * - Plusieurs instances peuvent tourner : chaque événement est réservé (`lockedUntil`)
 *   avant publication, une seule instance le publie.
 * - En cas d'échec, l'événement est retenté plus tard (délai croissant), sans limite :
 *   il sera publié dès le retour de RabbitMQ.
 * - Livraison « au moins une fois » : un consommateur peut recevoir deux fois le même
 *   événement (même `id`) et doit dédoublonner.
 */
@Injectable()
export class OrderEventsRelay
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(OrderEventsRelay.name);
  private readonly enabled: boolean;
  private readonly intervalMs: number;
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    @InjectModel(OrderEvent.name) private readonly events: Model<OrderEvent>,
    private readonly publisher: EventBusPublisher,
    config: ConfigService,
  ) {
    this.enabled = config.get<string>('OUTBOX_RELAY_ENABLED') !== 'false';
    this.intervalMs = Number(
      config.get<string>('OUTBOX_RELAY_INTERVAL_MS') ?? DEFAULT_INTERVAL_MS,
    );
  }

  onApplicationBootstrap(): void {
    if (!this.enabled || !this.publisher.isConfigured) {
      return;
    }
    this.timer = setInterval(() => void this.publishPending(), this.intervalMs);
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }

  /** Publie les événements en attente. Renvoie le nombre d'événements publiés. */
  async publishPending(now = () => new Date()): Promise<number> {
    if (this.running) {
      return 0;
    }
    this.running = true;
    let published = 0;
    try {
      for (let i = 0; i < BATCH_SIZE; i++) {
        const event = await this.claimNext(now());
        if (!event) {
          break;
        }
        if (!(await this.publishOne(event, now))) {
          // RabbitMQ probablement indisponible : inutile d'insister sur le reste du lot
          break;
        }
        published++;
      }
    } catch (error) {
      this.logger.error(
        `Relais des événements interrompu : ${(error as Error).message}`,
      );
    } finally {
      this.running = false;
    }
    return published;
  }

  private claimNext(at: Date): Promise<OrderEvent | null> {
    return this.events
      .findOneAndUpdate(
        {
          publishedAt: null,
          $or: [{ lockedUntil: null }, { lockedUntil: { $lte: at } }],
        },
        { $set: { lockedUntil: new Date(at.getTime() + LOCK_MS) } },
        { sort: { occurredAt: 1 }, returnDocument: 'after' },
      )
      .lean<OrderEvent>()
      .exec();
  }

  private async publishOne(
    event: OrderEvent,
    now: () => Date,
  ): Promise<boolean> {
    try {
      await this.publisher.publish(toEnvelope(event));
      await this.events
        .updateOne(
          { _id: event._id },
          { $set: { publishedAt: now(), lockedUntil: null, lastError: null } },
        )
        .exec();
      return true;
    } catch (error) {
      const attempts = event.publishAttempts + 1;
      const retryDelay = Math.min(1000 * 2 ** attempts, MAX_RETRY_DELAY_MS);
      this.logger.warn(
        `Publication de ${event.type} (${event._id}) échouée, tentative ${attempts} : ${(error as Error).message}`,
      );
      await this.events
        .updateOne(
          { _id: event._id },
          {
            $set: {
              lockedUntil: new Date(now().getTime() + retryDelay),
              lastError: (error as Error).message,
            },
            $inc: { publishAttempts: 1 },
          },
        )
        .exec();
      return false;
    }
  }
}
