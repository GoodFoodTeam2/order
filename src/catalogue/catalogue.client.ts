import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CatalogueProduct, CatalogueRestaurant } from './catalogue.types';

const DEFAULT_TIMEOUT_MS = 3000;

/**
 * Lecture de l'API publique du Catalogue. Les prix et la disponibilité viennent
 * toujours du Catalogue : la Commande ne fait jamais confiance aux prix envoyés par le client.
 */
@Injectable()
export class CatalogueClient {
  private readonly logger = new Logger(CatalogueClient.name);
  private readonly baseUrl: string;
  private readonly timeoutMs: number;

  constructor(config: ConfigService) {
    this.baseUrl = (
      config.get<string>('CATALOGUE_URL') ?? 'http://localhost:3000'
    ).replace(/\/+$/, '');
    this.timeoutMs = Number(
      config.get<string>('CATALOGUE_TIMEOUT_MS') ?? DEFAULT_TIMEOUT_MS,
    );
  }

  /** Restaurant actif, ou `null` s'il est inconnu ou inactif. */
  getRestaurant(restaurantId: string): Promise<CatalogueRestaurant | null> {
    return this.get(`/v1/restaurants/${encodeURIComponent(restaurantId)}`);
  }

  /**
   * Fiche détaillée d'un produit, ou `null` s'il n'existe pas, appartient à un autre
   * restaurant, est dans une catégorie désactivée, ou si le restaurant est inactif.
   */
  getProduct(
    restaurantId: string,
    productId: string,
  ): Promise<CatalogueProduct | null> {
    return this.get(
      `/v1/restaurants/${encodeURIComponent(restaurantId)}/products/${encodeURIComponent(productId)}`,
    );
  }

  private async get<T>(path: string): Promise<T | null> {
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      this.logger.error(
        `Catalogue injoignable (GET ${path}) : ${(error as Error).message}`,
      );
      throw new ServiceUnavailableException('Catalogue indisponible');
    }

    // 400 : identifiant mal formé côté Catalogue, traité comme une ressource introuvable
    if (response.status === 404 || response.status === 400) {
      return null;
    }
    if (!response.ok) {
      this.logger.error(
        `Catalogue en erreur (GET ${path}) : ${response.status}`,
      );
      throw new ServiceUnavailableException('Catalogue indisponible');
    }
    return (await response.json()) as T;
  }
}
