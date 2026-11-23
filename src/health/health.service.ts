import { Injectable, Logger } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { ConnectionStates, type Connection } from 'mongoose';

/** Délai maximal du ping de la base : Kong et l'orchestrateur attendent une réponse rapide. */
export const DATABASE_PING_TIMEOUT_MS = 2000;

export type DependencyStatus = 'up' | 'down';

export interface HealthReport {
  status: DependencyStatus;
  database: DependencyStatus;
}

/**
 * État du service pour Kong et l'orchestrateur. Seule la base est vérifiée : une panne de
 * RabbitMQ ne rend pas le service indisponible (événements conservés dans l'outbox, ENF-01).
 */
@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  constructor(@InjectConnection() private readonly connection: Connection) {}

  async check(): Promise<HealthReport> {
    const database = (await this.pingDatabase()) ? 'up' : 'down';
    return { status: database, database };
  }

  private async pingDatabase(): Promise<boolean> {
    const db = this.connection.db;
    if (this.connection.readyState !== ConnectionStates.connected || !db) {
      return false;
    }

    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(
        () =>
          reject(new Error(`délai de ${DATABASE_PING_TIMEOUT_MS} ms dépassé`)),
        DATABASE_PING_TIMEOUT_MS,
      );
    });
    try {
      await Promise.race([db.admin().ping(), timeout]);
      return true;
    } catch (error) {
      this.logger.warn(
        `Base de données injoignable : ${(error as Error).message}`,
      );
      return false;
    } finally {
      clearTimeout(timer);
    }
  }
}
