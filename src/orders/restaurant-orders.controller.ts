import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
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
import { RestaurantAccessGuard } from '../auth/guards/restaurant-access.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import type { AuthenticatedUser } from '../auth/user-role.enum';
import { UserRole } from '../auth/user-role.enum';
import type { RequestMeta } from '../common/request-meta.decorator';
import { ReqMeta } from '../common/request-meta.decorator';
import { ListOrdersQueryDto } from './dto/list-orders-query.dto';
import { OrderPageResponseDto } from './dto/order-page-response.dto';
import { OrderResponseDto } from './dto/order-response.dto';
import { UpdatePreparationStatusDto } from './dto/update-preparation-status.dto';
import { OrdersService } from './orders.service';
import { ActorType } from './schemas/order-audit-log.schema';

/**
 * Suivi des commandes d'un restaurant (SCRUM-101) : le franchisé n'accède qu'aux
 * restaurants listés dans son jeton, l'administrateur à tous.
 */
@ApiTags('Back-office — Commandes du restaurant')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Jeton absent, invalide ou expiré' })
@ApiForbiddenResponse({
  description: 'Rôle client, ou restaurant dont le franchisé n’a pas la charge',
})
@ApiBadRequestResponse({ description: 'Paramètres invalides' })
@UseGuards(JwtAuthGuard, RolesGuard, RestaurantAccessGuard)
@Roles(UserRole.FRANCHISEE, UserRole.ADMIN)
@Controller({
  path: 'back-office/restaurants/:restaurantId/orders',
  version: '1',
})
export class RestaurantOrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Get()
  @ApiOperation({
    summary: 'Commandes du restaurant',
    description:
      'Des plus récentes aux plus anciennes, paginées et filtrables par statut : ' +
      '`?status=paid&status=preparing` donne les commandes à préparer et en cours.',
  })
  list(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @Query() query: ListOrdersQueryDto,
  ): Promise<OrderPageResponseDto> {
    return this.ordersService.listForRestaurant(restaurantId, query);
  }

  @Get(':orderId')
  @ApiOperation({ summary: 'Détail d’une commande du restaurant' })
  @ApiNotFoundResponse({
    description: 'Commande inexistante ou d’un autre restaurant',
  })
  findOne(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @Param('orderId', ParseUUIDPipe) orderId: string,
  ): Promise<OrderResponseDto> {
    return this.ordersService.findForRestaurant(restaurantId, orderId);
  }

  @Patch(':orderId/status')
  @ApiOperation({
    summary: 'Faire avancer la préparation',
    description:
      '`preparing` : prise en charge d’une commande payée ; `completed` : préparation terminée. ' +
      'Chaque changement est daté, publié (`order.status_changed`) et audité.',
  })
  @ApiNotFoundResponse({
    description: 'Commande inexistante ou d’un autre restaurant',
  })
  @ApiUnprocessableEntityResponse({
    description:
      'Transition interdite (commande non payée, terminée ou annulée)',
  })
  @ApiConflictResponse({ description: 'Commande modifiée entre-temps' })
  updateStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: UpdatePreparationStatusDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<OrderResponseDto> {
    return this.ordersService.updatePreparationStatus(
      restaurantId,
      orderId,
      dto.status,
      {
        type:
          user.role === UserRole.ADMIN ? ActorType.ADMIN : ActorType.FRANCHISEE,
        id: user.id,
      },
      meta,
    );
  }
}
