import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiParam,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Customer } from '../auth/decorators/customer.decorator';
import type { AuthenticatedUser } from '../auth/user-role.enum';
import { CartsService } from './carts.service';
import { AddCartItemDto } from './dto/add-cart-item.dto';
import { CartResponseDto } from './dto/cart-response.dto';
import { UpdateCartItemDto } from './dto/update-cart-item.dto';

@ApiTags('Panier')
@Customer()
@Controller({ path: 'cart', version: '1' })
export class CartsController {
  constructor(private readonly cartsService: CartsService) {}

  @Get()
  @ApiOperation({
    summary: 'Panier du client connecté',
    description:
      'Le panier est conservé entre deux connexions. Panier vide si le client n’a jamais rien ajouté.',
  })
  getCart(@CurrentUser() user: AuthenticatedUser): Promise<CartResponseDto> {
    return this.cartsService.getCart(user.id);
  }

  @Post('items')
  @ApiOperation({
    summary: 'Ajouter un article',
    description:
      'Prix et disponibilité sont lus dans le Catalogue. Un même produit avec les mêmes choix est cumulé sur une seule ligne.',
  })
  @ApiBadRequestResponse({
    description: 'Corps invalide ou choix incompatibles avec les options',
  })
  @ApiNotFoundResponse({ description: 'Restaurant ou produit introuvable' })
  @ApiConflictResponse({
    description:
      'Le panier contient des articles d’un autre restaurant, ou a été modifié entre-temps',
  })
  @ApiUnprocessableEntityResponse({
    description: 'Produit indisponible ou quantité maximale dépassée',
  })
  @ApiServiceUnavailableResponse({ description: 'Catalogue injoignable' })
  addItem(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: AddCartItemDto,
  ): Promise<CartResponseDto> {
    return this.cartsService.addItem(user.id, dto);
  }

  @Patch('items/:itemId')
  @ApiOperation({ summary: 'Modifier la quantité d’un article' })
  @ApiParam({
    name: 'itemId',
    description: 'Identifiant de la ligne du panier',
  })
  @ApiNotFoundResponse({ description: 'Article absent du panier' })
  @ApiConflictResponse({ description: 'Panier modifié entre-temps' })
  updateItem(
    @CurrentUser() user: AuthenticatedUser,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Body() dto: UpdateCartItemDto,
  ): Promise<CartResponseDto> {
    return this.cartsService.updateItem(user.id, itemId, dto);
  }

  @Delete('items/:itemId')
  @ApiOperation({ summary: 'Supprimer un article' })
  @ApiParam({
    name: 'itemId',
    description: 'Identifiant de la ligne du panier',
  })
  @ApiNotFoundResponse({ description: 'Article absent du panier' })
  @ApiConflictResponse({ description: 'Panier modifié entre-temps' })
  removeItem(
    @CurrentUser() user: AuthenticatedUser,
    @Param('itemId', ParseUUIDPipe) itemId: string,
  ): Promise<CartResponseDto> {
    return this.cartsService.removeItem(user.id, itemId);
  }

  @Delete()
  @ApiOperation({ summary: 'Vider le panier' })
  clear(@CurrentUser() user: AuthenticatedUser): Promise<CartResponseDto> {
    return this.cartsService.clear(user.id);
  }
}
