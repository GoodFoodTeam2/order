import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  AmqpConnectionManager,
  ChannelWrapper,
  connect,
} from 'amqp-connection-manager';
import { ConfirmChannel, ConsumeMessage } from 'amqplib';
import { isISO8601, isUUID } from 'class-validator';
import { setTimeout } from 'node:timers/promises';
import { OrdersService } from './orders.service';

const QUEUE = 'order.delivery-events';
const ROUTING_KEY = 'delivery.status_changed';

type CompletedDelivery = {
  orderId: string;
  restaurantId: string;
  customerId: string;
  changedAt: Date;
};

/** Ignore les états de livraison sans incidence sur l’état de préparation de la commande. */
export function readCompletedDelivery(body: Buffer): CompletedDelivery | null {
  const event = JSON.parse(body.toString('utf8')) as {
    type?: string;
    version?: number;
    source?: string;
    data?: Partial<
      Record<
        'orderId' | 'restaurantId' | 'customerId' | 'changedAt' | 'to',
        string
      >
    >;
  } | null;
  if (
    event?.type !== ROUTING_KEY ||
    event.version !== 1 ||
    event.source !== 'delivery-service' ||
    !event.data ||
    typeof event.data.to !== 'string'
  ) {
    throw new Error('Événement de livraison invalide');
  }
  if (event.data.to !== 'delivered') return null;
  const { orderId, restaurantId, customerId, changedAt } = event.data;
  if (
    !orderId ||
    !isUUID(orderId) ||
    !restaurantId ||
    !isUUID(restaurantId) ||
    !customerId ||
    !isUUID(customerId) ||
    !changedAt ||
    !isISO8601(changedAt, { strict: true }) ||
    !Number.isFinite(Date.parse(changedAt))
  ) {
    throw new Error('Identification ou date de la livraison invalide');
  }
  return { orderId, restaurantId, customerId, changedAt: new Date(changedAt) };
}

@Injectable()
export class DeliveryEventsConsumer implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DeliveryEventsConsumer.name);
  private connection?: AmqpConnectionManager;
  private channel?: ChannelWrapper;
  private stopping = false;

  constructor(
    private readonly config: ConfigService,
    private readonly orders: OrdersService,
  ) {}

  onModuleInit(): void {
    const url = this.config.get<string>('EVENT_BUS_URL');
    if (!url) return;
    const exchange =
      this.config.get<string>('EVENT_BUS_EXCHANGE') ?? 'goodfood.events';
    const deadLetterExchange = `${exchange}.dead-letter`;
    this.connection = connect([url]);
    this.channel = this.connection.createChannel({
      setup: async (channel: ConfirmChannel) => {
        await channel.assertExchange(exchange, 'topic', { durable: true });
        await channel.assertExchange(deadLetterExchange, 'direct', {
          durable: true,
        });
        await channel.assertQueue(`${QUEUE}.dead-letter`, {
          durable: true,
          arguments: { 'x-queue-type': 'quorum' },
        });
        await channel.bindQueue(
          `${QUEUE}.dead-letter`,
          deadLetterExchange,
          QUEUE,
        );
        await channel.assertQueue(QUEUE, {
          durable: true,
          deadLetterExchange,
          deadLetterRoutingKey: QUEUE,
          arguments: { 'x-queue-type': 'quorum', 'x-delivery-limit': 10 },
        });
        await channel.bindQueue(QUEUE, exchange, ROUTING_KEY);
        await channel.prefetch(1);
        await channel.consume(QUEUE, (message) => {
          if (!message) return;
          void this.consume(channel, message).catch(() => {
            this.logger.warn('Canal fermé avant acquittement de la livraison');
          });
        });
      },
    });
    this.channel.on('error', () =>
      this.logger.warn('Canal de livraison indisponible'),
    );
  }

  private async consume(
    channel: ConfirmChannel,
    message: ConsumeMessage,
  ): Promise<void> {
    let delivery: CompletedDelivery | null;
    try {
      delivery = readCompletedDelivery(message.content);
    } catch {
      this.logger.error('Événement de livraison illisible ou invalide');
      channel.nack(message, false, false);
      return;
    }
    if (delivery) {
      let delay = 1_000;
      while (!this.stopping) {
        try {
          await this.orders.markDelivered(
            delivery.orderId,
            delivery.restaurantId,
            delivery.customerId,
            delivery.changedAt,
          );
          break;
        } catch {
          this.logger.warn(
            'Clôture non acquittée, nouvelle tentative de répercussion',
          );
          await setTimeout(delay);
          delay = Math.min(delay * 2, 30_000);
        }
      }
    }
    if (!this.stopping) channel.ack(message);
  }

  async onModuleDestroy(): Promise<void> {
    this.stopping = true;
    await this.channel?.close();
    await this.connection?.close();
  }
}
