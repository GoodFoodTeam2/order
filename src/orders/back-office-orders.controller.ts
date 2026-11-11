import {
  Body,
  Controller,
  Param,
  ParseUUIDPipe,
  Patch,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import type { AuthenticatedUser } from '../auth/user-role.enum';
import { UserRole } from '../auth/user-role.enum';
import type { RequestMeta } from '../common/request-meta.decorator';
import { ReqMeta } from '../common/request-meta.decorator';
import { OrderResponseDto } from './dto/order-response.dto';
import { UpdateOrderStatusDto } from './dto/update-order-status.dto';
import { OrderStatus } from './order-status';
import { OrdersService } from './orders.service';
import { ActorType } from './schemas/order-audit-log.schema';

/**
 * Pilotage du cycle de vie par un administrateur. Le suivi des commandes par les
 * franchisés (liste par restaurant, accès limité à leur restaurant) relève de SCRUM-101.
 */
@ApiTags('Back-office — Commandes')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Jeton absent, invalide ou expiré' })
@ApiForbiddenResponse({ description: 'Rôle autre qu’administrateur' })
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
@Controller({ path: 'back-office/orders', version: '1' })
export class BackOfficeOrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Patch(':orderId/status')
  @ApiOperation({
    summary: 'Changer le statut d’une commande',
    description:
      'Statuts possibles : `preparing`, `completed`, `cancelled`, selon le cycle de vie ' +
      '(created → paid → preparing → completed ; annulation avant la fin). `paid` est réservé au paiement ; ' +
      'une commande payée s’annule par le remboursement.',
  })
  @ApiNotFoundResponse({ description: 'Commande inexistante' })
  @ApiUnprocessableEntityResponse({ description: 'Transition interdite' })
  @ApiConflictResponse({
    description:
      'Commande modifiée entre-temps, ou commande payée à annuler (passer par le remboursement)',
  })
  async updateStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: UpdateOrderStatusDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<OrderResponseDto> {
    if (dto.status === OrderStatus.CANCELLED) {
      await this.ordersService.assertCancellableWithoutRefund(orderId);
    }
    return this.ordersService.changeStatus(
      orderId,
      dto.status,
      { type: ActorType.ADMIN, id: user.id },
      meta,
    );
  }
}
