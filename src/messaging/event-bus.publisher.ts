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
import { ConfirmChannel } from 'amqplib';
import { EventEnvelope } from './event-envelope';

const DEFAULT_EXCHANGE = 'goodfood.events';
const DEFAULT_PUBLISH_TIMEOUT_MS = 5000;

/**
 * Publication sur l'Event Bus (RabbitMQ, AMQP). Exchange de type `topic`, durable ;
 * la clé de routage est le type de l'événement (`order.created`...) : la Livraison et le
 * Reporting créent leurs propres files et s'abonnent aux clés qui les intéressent.
 *
 * Les messages sont persistants et confirmés par RabbitMQ (publisher confirms) :
 * `publish` n'aboutit que si le broker a bien reçu le message. La connexion est rétablie
 * automatiquement en cas de coupure.
 */
@Injectable()
export class EventBusPublisher implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EventBusPublisher.name);
  private readonly url?: string;
  private readonly exchange: string;
  private readonly publishTimeoutMs: number;
  private connection?: AmqpConnectionManager;
  private channel?: ChannelWrapper;

  constructor(config: ConfigService) {
    this.url = config.get<string>('EVENT_BUS_URL') || undefined;
    this.exchange =
      config.get<string>('EVENT_BUS_EXCHANGE') ?? DEFAULT_EXCHANGE;
    this.publishTimeoutMs = Number(
      config.get<string>('EVENT_BUS_PUBLISH_TIMEOUT_MS') ??
        DEFAULT_PUBLISH_TIMEOUT_MS,
    );
  }

  onModuleInit(): void {
    if (!this.url) {
      this.logger.warn(
        'EVENT_BUS_URL absente : les événements restent en attente dans order_events.',
      );
      return;
    }

    this.connection = connect([this.url]);
    this.connection.on('connect', () => this.logger.log('Connecté à RabbitMQ'));
    this.connection.on('disconnect', ({ err }) =>
      this.logger.warn(`Déconnecté de RabbitMQ : ${err?.message ?? 'inconnu'}`),
    );

    this.channel = this.connection.createChannel({
      confirm: true,
      setup: (channel: ConfirmChannel) =>
        channel.assertExchange(this.exchange, 'topic', { durable: true }),
    });
    // Sans écouteur, un échec de mise en place du canal (coupure, arrêt du service)
    // deviendrait une exception non gérée ; le canal est recréé à la reconnexion.
    this.channel.on('error', (err: Error) =>
      this.logger.warn(`Canal RabbitMQ en erreur : ${err.message}`),
    );
  }

  async onModuleDestroy(): Promise<void> {
    await this.channel?.close();
    await this.connection?.close();
  }

  get isConfigured(): boolean {
    return this.channel !== undefined;
  }

  async publish(event: EventEnvelope): Promise<void> {
    if (!this.channel) {
      throw new Error('Event Bus non configuré (EVENT_BUS_URL)');
    }
    await this.channel.publish(
      this.exchange,
      event.type,
      Buffer.from(JSON.stringify(event)),
      {
        persistent: true,
        contentType: 'application/json',
        messageId: event.id,
        type: event.type,
        timestamp: Math.floor(new Date(event.occurredAt).getTime() / 1000),
        appId: event.source,
        timeout: this.publishTimeoutMs,
      },
    );
  }
}
