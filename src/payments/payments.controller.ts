import { Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Customer } from '../auth/decorators/customer.decorator';
import type { AuthenticatedUser } from '../auth/user-role.enum';
import {
  PaymentResponseDto,
  PaymentSessionResponseDto,
} from './dto/payment-response.dto';
import { PaymentsService } from './payments.service';

@ApiTags('Paiements')
@Customer()
@Controller({ path: 'orders/:orderId/payments', version: '1' })
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Post()
  @ApiOperation({
    summary: 'Payer la commande en ligne',
    description:
      'Crée (ou reprend) le paiement chez le prestataire et renvoie un `clientSecret` pour le SDK du ' +
      'prestataire côté front (Stripe Elements / PaymentSheet). La carte est saisie chez le prestataire : ' +
      'aucune donnée de carte ne transite par Good Food. Le résultat arrive par webhook ; la commande ' +
      'passe à `paid` uniquement une fois le paiement accepté.',
  })
  @ApiNotFoundResponse({
    description: 'Commande inexistante ou d’un autre client',
  })
  @ApiConflictResponse({ description: 'Commande déjà payée' })
  @ApiUnprocessableEntityResponse({ description: 'Commande annulée' })
  @ApiServiceUnavailableResponse({
    description: 'Prestataire de paiement indisponible',
  })
  start(
    @CurrentUser() user: AuthenticatedUser,
    @Param('orderId', ParseUUIDPipe) orderId: string,
  ): Promise<PaymentSessionResponseDto> {
    return this.paymentsService.startPayment(user.id, orderId);
  }

  @Get()
  @ApiOperation({
    summary: 'Suivi des paiements de la commande',
    description:
      'Statuts : `pending` (en attente), `accepted` (accepté), `refused` (refusé), `refunded` (remboursé).',
  })
  @ApiNotFoundResponse({
    description: 'Commande inexistante ou d’un autre client',
  })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Param('orderId', ParseUUIDPipe) orderId: string,
  ): Promise<PaymentResponseDto[]> {
    return this.paymentsService.listForCustomer(user.id, orderId);
  }
}
