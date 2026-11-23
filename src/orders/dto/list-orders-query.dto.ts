import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsEnum,
  IsInt,
  IsOptional,
  Max,
  Min,
} from 'class-validator';
import { OrderStatus } from '../order-status';

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

/** Pagination et filtres d'une liste de commandes (les plus récentes d'abord). */
export class ListOrdersQueryDto {
  /** Numéro de page, à partir de 1. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  /** Nombre de commandes par page (100 au maximum). */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE_SIZE)
  limit: number = DEFAULT_PAGE_SIZE;

  /**
   * Statuts à afficher ; répéter le paramètre pour en garder plusieurs
   * (`?status=paid&status=preparing`). Tous les statuts par défaut.
   */
  @IsOptional()
  @Transform(({ value }: { value: unknown }): unknown[] =>
    Array.isArray(value) ? (value as unknown[]) : [value],
  )
  @ArrayMaxSize(Object.values(OrderStatus).length)
  @IsEnum(OrderStatus, { each: true })
  status?: OrderStatus[];
}
