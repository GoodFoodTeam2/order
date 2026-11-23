import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Customer } from '../auth/decorators/customer.decorator';
import type { AuthenticatedUser } from '../auth/user-role.enum';
import type { RequestMeta } from '../common/request-meta.decorator';
import { ReqMeta } from '../common/request-meta.decorator';
import { CreateOrderDto } from './dto/create-order.dto';
import { ListOrdersQueryDto } from './dto/list-orders-query.dto';
import { OrderPageResponseDto } from './dto/order-page-response.dto';
import { OrderResponseDto } from './dto/order-response.dto';
import { OrdersService } from './orders.service';

@ApiTags('Commandes')
@Customer()
@Controller({ path: 'orders', version: '1' })
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Post()
  @ApiOperation({
    summary: 'Valider le panier et créer la commande',
    description:
      'Prix et disponibilité revérifiés dans le Catalogue, promotions appliquées, total calculé côté serveur. ' +
      'La commande est créée au statut `created` (en attente de paiement), le panier est vidé et ' +
      '`order.created` est publié sur l’Event Bus.',
  })
  @ApiBadRequestResponse({ description: 'Corps invalide' })
  @ApiConflictResponse({
    description:
      'Articles plus disponibles, ou panier modifié pendant la validation',
  })
  @ApiUnprocessableEntityResponse({
    description:
      'Panier vide, restaurant fermé, montant minimal non atteint, code promo invalide',
  })
  @ApiServiceUnavailableResponse({ description: 'Catalogue injoignable' })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateOrderDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<OrderResponseDto> {
    return this.ordersService.createFromCart(user.id, dto, meta);
  }

  @Get()
  @ApiOperation({
    summary: 'Historique des commandes du client',
    description:
      'Commandes du client connecté uniquement, des plus récentes aux plus anciennes, ' +
      'paginées (`page`, `limit`) et filtrables par statut.',
  })
  @ApiBadRequestResponse({ description: 'Pagination ou statut invalide' })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListOrdersQueryDto,
  ): Promise<OrderPageResponseDto> {
    return this.ordersService.listForCustomer(user.id, query);
  }

  @Get(':orderId')
  @ApiOperation({ summary: 'Détail d’une commande du client' })
  @ApiNotFoundResponse({
    description: 'Commande inexistante ou d’un autre client',
  })
  findOne(
    @CurrentUser() user: AuthenticatedUser,
    @Param('orderId', ParseUUIDPipe) orderId: string,
  ): Promise<OrderResponseDto> {
    return this.ordersService.findForCustomer(user.id, orderId);
  }

  @Post(':orderId/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Annuler sa commande',
    description: 'Possible uniquement tant que la commande n’est pas payée.',
  })
  @ApiNotFoundResponse({
    description: 'Commande inexistante ou d’un autre client',
  })
  @ApiForbiddenResponse({ description: 'Commande déjà payée' })
  @ApiUnprocessableEntityResponse({ description: 'Commande déjà annulée' })
  cancel(
    @CurrentUser() user: AuthenticatedUser,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @ReqMeta() meta: RequestMeta,
  ): Promise<OrderResponseDto> {
    return this.ordersService.cancelByCustomer(user.id, orderId, meta);
  }
}
