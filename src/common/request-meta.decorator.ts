import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { Request } from 'express';

/** Informations techniques de la requête, conservées dans le journal d'audit. */
export interface RequestMeta {
  ipAddress: string | null;
  userAgent: string | null;
}

export const ReqMeta = createParamDecorator(
  (_data: unknown, context: ExecutionContext): RequestMeta => {
    const request = context.switchToHttp().getRequest<Request>();
    return {
      ipAddress: request.ip ?? null,
      userAgent: request.get('user-agent') ?? null,
    };
  },
);
