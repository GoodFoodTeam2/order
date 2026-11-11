import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Error as MongooseError, Model } from 'mongoose';
import { CatalogueClient } from '../catalogue/catalogue.client';
import {
  lineKey,
  MAX_ITEM_QUANTITY,
  resolveChoices,
  unitPriceCents,
} from './cart-pricing';
import { AddCartItemDto } from './dto/add-cart-item.dto';
import { CartResponseDto } from './dto/cart-response.dto';
import { UpdateCartItemDto } from './dto/update-cart-item.dto';
import { Cart, CartDocument, CartItem } from './schemas/cart.schema';

const DUPLICATE_KEY_ERROR = 11000;

@Injectable()
export class CartsService {
  constructor(
    @InjectModel(Cart.name) private readonly carts: Model<Cart>,
    private readonly catalogue: CatalogueClient,
  ) {}

  async getCart(customerId: string): Promise<CartResponseDto> {
    const cart = await this.carts.findOne({ customerId }).lean<Cart>().exec();
    return cart ? CartResponseDto.fromSchema(cart) : CartResponseDto.empty();
  }

  /** Panier tel qu'enregistré (avec sa version), pour la validation de la commande. */
  findForCheckout(
    customerId: string,
  ): Promise<(Cart & { __v: number }) | null> {
    return this.carts
      .findOne({ customerId })
      .lean<Cart & { __v: number }>()
      .exec();
  }

  /**
   * Vide le panier une fois la commande créée, dans la transaction de la commande.
   * Échoue (409) si le panier a été modifié depuis sa lecture : la commande ne doit pas
   * être créée à partir d'un panier périmé.
   */
  async clearAfterCheckout(
    customerId: string,
    version: number,
    session: ClientSession,
  ): Promise<void> {
    const result = await this.carts
      .updateOne(
        { customerId, __v: version },
        {
          $set: { items: [], restaurant: null, itemsTotalCents: 0 },
          $inc: { __v: 1 },
        },
      )
      .session(session)
      .exec();
    if (result.matchedCount === 0) {
      throw new ConflictException(
        'Le panier a été modifié pendant la validation, veuillez réessayer',
      );
    }
  }

  async addItem(
    customerId: string,
    dto: AddCartItemDto,
  ): Promise<CartResponseDto> {
    const quantity = dto.quantity ?? 1;
    const cart =
      (await this.carts.findOne({ customerId }).exec()) ??
      new this.carts({ customerId });

    if (
      cart.restaurant &&
      cart.items.length > 0 &&
      cart.restaurant.id !== dto.restaurantId
    ) {
      throw new ConflictException(
        `Le panier contient déjà des articles de « ${cart.restaurant.name} ». ` +
          'Videz-le avant de commander dans un autre restaurant.',
      );
    }

    const product = await this.catalogue.getProduct(
      dto.restaurantId,
      dto.productId,
    );
    if (!product) {
      throw new NotFoundException(
        `Produit introuvable dans ce restaurant : ${dto.productId}`,
      );
    }
    if (!product.isAvailable) {
      throw new UnprocessableEntityException(
        `« ${product.name} » n'est plus disponible`,
      );
    }
    const choices = resolveChoices(product, dto.choiceIds ?? []);

    if (!cart.restaurant || cart.items.length === 0) {
      const restaurant = await this.catalogue.getRestaurant(dto.restaurantId);
      if (!restaurant) {
        throw new NotFoundException(
          `Restaurant introuvable : ${dto.restaurantId}`,
        );
      }
      cart.restaurant = {
        id: restaurant.id,
        name: restaurant.name,
        currencyCode: restaurant.currencyCode,
      };
    }

    const key = lineKey(product.id, choices);
    const existing = cart.items.find(
      (item) => lineKey(item.productId, item.choices) === key,
    );
    const unitPrice = unitPriceCents(product.priceCents, choices);

    if (existing) {
      this.assertQuantity(existing.quantity + quantity);
      existing.quantity += quantity;
      // Le prix le plus récent du Catalogue s'applique à toute la ligne
      existing.name = product.name;
      existing.basePriceCents = product.priceCents;
      existing.choices = choices;
      existing.unitPriceCents = unitPrice;
    } else {
      cart.items.push({
        productId: product.id,
        name: product.name,
        basePriceCents: product.priceCents,
        choices,
        unitPriceCents: unitPrice,
        quantity,
      } as CartItem);
    }

    return this.recomputeAndSave(cart);
  }

  async updateItem(
    customerId: string,
    itemId: string,
    dto: UpdateCartItemDto,
  ): Promise<CartResponseDto> {
    const cart = await this.findCartWithItem(customerId, itemId);
    const item = cart.items.find((candidate) => candidate.id === itemId)!;
    item.quantity = dto.quantity;
    return this.recomputeAndSave(cart);
  }

  async removeItem(
    customerId: string,
    itemId: string,
  ): Promise<CartResponseDto> {
    const cart = await this.findCartWithItem(customerId, itemId);
    cart.items = cart.items.filter((item) => item.id !== itemId);
    if (cart.items.length === 0) {
      cart.restaurant = null;
    }
    return this.recomputeAndSave(cart);
  }

  async clear(customerId: string): Promise<CartResponseDto> {
    const cart = await this.carts.findOne({ customerId }).exec();
    if (!cart) {
      return CartResponseDto.empty();
    }
    cart.items = [];
    cart.restaurant = null;
    return this.recomputeAndSave(cart);
  }

  private async findCartWithItem(
    customerId: string,
    itemId: string,
  ): Promise<CartDocument> {
    const cart = await this.carts.findOne({ customerId }).exec();
    if (!cart?.items.some((item) => item.id === itemId)) {
      throw new NotFoundException(
        `Article introuvable dans le panier : ${itemId}`,
      );
    }
    return cart;
  }

  private assertQuantity(quantity: number): void {
    if (quantity > MAX_ITEM_QUANTITY) {
      throw new UnprocessableEntityException(
        `Quantité maximale par article : ${MAX_ITEM_QUANTITY}`,
      );
    }
  }

  /** Recalcule chaque ligne et le total du panier, puis enregistre. */
  private async recomputeAndSave(cart: CartDocument): Promise<CartResponseDto> {
    let total = 0;
    for (const item of cart.items) {
      item.lineTotalCents = item.unitPriceCents * item.quantity;
      total += item.lineTotalCents;
    }
    cart.itemsTotalCents = total;

    try {
      await cart.save();
    } catch (error) {
      if (
        error instanceof MongooseError.VersionError ||
        (error as { code?: number }).code === DUPLICATE_KEY_ERROR
      ) {
        throw new ConflictException(
          'Le panier a été modifié entre-temps, veuillez réessayer',
        );
      }
      throw error;
    }
    return CartResponseDto.fromSchema(cart.toObject());
  }
}
