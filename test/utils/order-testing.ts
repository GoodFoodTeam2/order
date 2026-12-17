import { Connection } from 'mongoose';
import { CartsService } from '../../src/carts/carts.service';
import { Cart, CartSchema } from '../../src/carts/schemas/cart.schema';
import { CatalogueClient } from '../../src/catalogue/catalogue.client';
import { CreateOrderDto } from '../../src/orders/dto/create-order.dto';
import { OrdersService } from '../../src/orders/orders.service';
import {
  OrderAuditLog,
  OrderAuditLogSchema,
} from '../../src/orders/schemas/order-audit-log.schema';
import {
  OrderEvent,
  OrderEventSchema,
} from '../../src/orders/schemas/order-event.schema';
import { Order, OrderSchema } from '../../src/orders/schemas/order.schema';
import { PromotionsService } from '../../src/promotions/promotions.service';
import {
  Promotion,
  PromotionSchema,
} from '../../src/promotions/schemas/promotion.schema';
import {
  BACON,
  BURGER,
  FakeCatalogueClient,
  FRIES,
  RARE,
  RESTAURANT,
} from './catalogue-fixtures';
import { createFakeConnection, createInMemoryModel } from './in-memory-model';

export const CHECKOUT: CreateOrderDto = {
  customer: {
    firstName: 'Camille',
    lastName: 'Martin',
    email: 'camille@example.com',
    phone: '+33612345678',
  },
  shippingAddress: {
    line1: '12 rue du Taur',
    postalCode: '31000',
    city: 'Toulouse',
    countryIsoCode: 'FR',
  },
};

/**
 * Services panier + commande branchés sur des modèles en mémoire, pour tester les
 * modules qui s'appuient sur une commande existante (paiement).
 */
export function createOrderTestingContext() {
  const catalogue = new FakeCatalogueClient();
  const carts = new CartsService(
    createInMemoryModel<Cart>(Cart.name, CartSchema).model,
    catalogue as unknown as CatalogueClient,
  );
  const promotions = createInMemoryModel<Promotion>(
    Promotion.name,
    PromotionSchema,
  );
  const orders = createInMemoryModel<Order>(Order.name, OrderSchema);
  const events = createInMemoryModel<OrderEvent>(
    OrderEvent.name,
    OrderEventSchema,
  );
  const auditLogs = createInMemoryModel<OrderAuditLog>(
    OrderAuditLog.name,
    OrderAuditLogSchema,
  );
  const connection = createFakeConnection();
  const ordersService = new OrdersService(
    orders.model,
    events.model,
    auditLogs.model,
    connection as unknown as Connection,
    carts,
    catalogue as unknown as CatalogueClient,
    new PromotionsService(promotions.model),
  );

  /** Commande type de 36,30 € (33,80 € d'articles + 2,50 € de livraison). */
  async function placeOrder(customerId: string, dto = CHECKOUT) {
    await carts.addItem(customerId, {
      restaurantId: RESTAURANT.id,
      productId: BURGER.id,
      choiceIds: [RARE, BACON],
      quantity: 2,
    });
    await carts.addItem(customerId, {
      restaurantId: RESTAURANT.id,
      productId: FRIES.id,
      quantity: 2,
    });
    return ordersService.createFromCart(customerId, dto);
  }

  return {
    connection,
    ordersService,
    promotions,
    orders,
    events,
    auditLogs,
    placeOrder,
  };
}
