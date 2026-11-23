import { IsIn } from 'class-validator';
import { OrderStatus } from '../order-status';

/**
 * Statuts qu'un franchisé applique pendant la préparation : prise en charge d'une
 * commande payée, puis fin de préparation.
 */
export const PREPARATION_STATUSES = [
  OrderStatus.PREPARING,
  OrderStatus.COMPLETED,
] as const;

export class UpdatePreparationStatusDto {
  @IsIn(PREPARATION_STATUSES)
  status: (typeof PREPARATION_STATUSES)[number];
}
