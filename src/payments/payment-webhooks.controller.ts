import {
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  type RawBodyRequest,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Request } from 'express';
import { PaymentsService } from './payments.service';

/**
 * Notifications du prestataire de paiement. Route publique (pas de jeton) : l'authenticité
 * est garantie par la signature du prestataire, vérifiée sur le corps brut de la requête.
 * Kong doit l'exposer sans authentification.
 */
@ApiTags('Paiements')
@Controller({ path: 'payments/webhook', version: '1' })
export class PaymentWebhooksController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Webhook du prestataire de paiement',
    description:
      'Appelé par le prestataire (Stripe : en-tête `Stripe-Signature`). Ne pas appeler depuis le front.',
  })
  @ApiOkResponse({ description: 'Notification traitée ou ignorée' })
  @ApiBadRequestResponse({ description: 'Signature invalide' })
  async handle(@Req() request: RawBodyRequest<Request>): Promise<void> {
    await this.paymentsService.handleWebhook(request.rawBody, request.headers);
  }
}
