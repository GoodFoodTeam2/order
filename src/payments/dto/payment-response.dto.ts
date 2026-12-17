import { PaymentStatus } from '../payment-status';
import { OrderPayment } from '../schemas/order-payment.schema';

export class PaymentResponseDto {
  id: string;
  orderId: string;
  provider: string;
  /** `pending` (en attente), `accepted` (accepté), `refused` (refusé), `refunded` (remboursé). */
  status: PaymentStatus;
  amountCents: number;
  currency: string;
  failureReason: string | null;
  acceptedAt: Date | null;
  refusedAt: Date | null;
  refundedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;

  static fromSchema(payment: OrderPayment): PaymentResponseDto {
    return {
      id: payment._id,
      orderId: payment.orderId,
      provider: payment.provider,
      status: payment.status,
      amountCents: payment.amountCents,
      currency: payment.currency,
      failureReason: payment.failureReason,
      acceptedAt: payment.acceptedAt,
      refusedAt: payment.refusedAt,
      refundedAt: payment.refundedAt,
      createdAt: payment.createdAt,
      updatedAt: payment.updatedAt,
    };
  }
}

export class PaymentSessionResponseDto extends PaymentResponseDto {
  /**
   * Secret à transmettre au SDK du prestataire côté front (Stripe Elements / PaymentSheet)
   * pour que le client saisisse sa carte chez le prestataire. `null` si rien à payer.
   */
  clientSecret: string | null;
}
