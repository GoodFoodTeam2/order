import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from '../auth/auth.module';
import { CartsModule } from '../carts/carts.module';
import { CatalogueModule } from '../catalogue/catalogue.module';
import { MessagingModule } from '../messaging/messaging.module';
import { PromotionsModule } from '../promotions/promotions.module';
import { BackOfficeOrdersController } from './back-office-orders.controller';
import { DeliveryEventsConsumer } from './delivery-events.consumer';
import { OrderEventsRelay } from './order-events.relay';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { RestaurantOrdersController } from './restaurant-orders.controller';
import {
  OrderAuditLog,
  OrderAuditLogSchema,
} from './schemas/order-audit-log.schema';
import { OrderEvent, OrderEventSchema } from './schemas/order-event.schema';
import { Order, OrderSchema } from './schemas/order.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Order.name, schema: OrderSchema },
      { name: OrderEvent.name, schema: OrderEventSchema },
      { name: OrderAuditLog.name, schema: OrderAuditLogSchema },
    ]),
    AuthModule,
    CartsModule,
    CatalogueModule,
    PromotionsModule,
    MessagingModule,
  ],
  controllers: [
    OrdersController,
    BackOfficeOrdersController,
    RestaurantOrdersController,
  ],
  providers: [OrdersService, OrderEventsRelay, DeliveryEventsConsumer],
  exports: [OrdersService],
})
export class OrdersModule {}
