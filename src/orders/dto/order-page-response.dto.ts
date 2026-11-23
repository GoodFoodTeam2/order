import { Order } from '../schemas/order.schema';
import { OrderResponseDto } from './order-response.dto';

/** Page d'une liste de commandes, des plus récentes aux plus anciennes. */
export class OrderPageResponseDto {
  items: OrderResponseDto[];
  /** Page courante, à partir de 1. */
  page: number;
  /** Taille de page demandée. */
  limit: number;
  /** Nombre total de commandes correspondant aux filtres. */
  total: number;
  /** Nombre total de pages (0 si aucune commande). */
  totalPages: number;

  static of(
    orders: Order[],
    page: number,
    limit: number,
    total: number,
  ): OrderPageResponseDto {
    return {
      items: orders.map((order) => OrderResponseDto.fromSchema(order)),
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    };
  }
}
