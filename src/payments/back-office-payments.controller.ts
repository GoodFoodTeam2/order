import {
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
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
import { ActorType } from '../orders/schemas/order-audit-log.schema';
import { PaymentResponseDto } from './dto/payment-response.dto';
import { PaymentsService } from './payments.service';

@ApiTags('Back-office — Commandes')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Jeton absent, invalide ou expiré' })
@ApiForbiddenResponse({ description: 'Rôle autre qu’administrateur' })
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
@Controller({ path: 'back-office/orders/:orderId/refund', version: '1' })
export class BackOfficePaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Rembourser une commande payée',
    description:
      'Rembourse intégralement le paiement accepté chez le prestataire et annule la commande si elle ' +
      'n’est pas terminée. Le paiement passe à `refunded` dès la confirmation du prestataire.',
  })
  @ApiNotFoundResponse({ description: 'Commande inexistante' })
  @ApiUnprocessableEntityResponse({
    description: 'Aucun paiement accepté à rembourser',
  })
  @ApiServiceUnavailableResponse({
    description: 'Prestataire de paiement indisponible',
  })
  refund(
    @CurrentUser() user: AuthenticatedUser,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @ReqMeta() meta: RequestMeta,
  ): Promise<PaymentResponseDto> {
    return this.paymentsService.refundOrder(
      orderId,
      { type: ActorType.ADMIN, id: user.id },
      meta,
    );
  }
}
