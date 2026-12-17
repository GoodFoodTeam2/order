import { IsIn } from 'class-validator';
import { OrderStatus } from '../order-status';

/** Statuts qu'un administrateur peut appliquer. `paid` est réservé au paiement. */
export const BACK_OFFICE_STATUSES = [
  OrderStatus.PREPARING,
  OrderStatus.COMPLETED,
  OrderStatus.CANCELLED,
] as const;

export class UpdateOrderStatusDto {
  @IsIn(BACK_OFFICE_STATUSES)
  status: (typeof BACK_OFFICE_STATUSES)[number];
}
