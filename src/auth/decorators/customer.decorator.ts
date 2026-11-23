import { applyDecorators, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../guards/jwt-auth.guard';
import { RolesGuard } from '../guards/roles.guard';
import { UserRole } from '../user-role.enum';
import { Roles } from './roles.decorator';

/** Route réservée au client connecté : il n'accède qu'à ses propres données. */
export const Customer = () =>
  applyDecorators(
    UseGuards(JwtAuthGuard, RolesGuard),
    Roles(UserRole.CLIENT),
    ApiBearerAuth(),
    ApiUnauthorizedResponse({
      description: 'Jeton absent, invalide ou expiré',
    }),
    ApiForbiddenResponse({ description: 'Rôle autre que client' }),
  );
