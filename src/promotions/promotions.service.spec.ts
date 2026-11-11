import { UnprocessableEntityException } from '@nestjs/common';
import { Model } from 'mongoose';
import { createInMemoryModel } from '../../test/utils/in-memory-model';
import { PromotionType } from './promotion-type.enum';
import { PromotionsService } from './promotions.service';
import { Promotion, PromotionSchema } from './schemas/promotion.schema';

const RESTAURANT_ID = '01a181e3-dd36-735f-8c45-f1c0669670fe';
const OTHER_RESTAURANT_ID = '01a181e3-dd37-7c11-9a2b-5d0e3c1f4a77';
const NOW = new Date('2026-11-11T12:00:00Z');
const context = {
  restaurantId: RESTAURANT_ID,
  itemsTotalCents: 3000,
  shippingTotalCents: 250,
  at: NOW,
};

describe('PromotionsService', () => {
  let service: PromotionsService;
  let model: Model<Promotion>;

  const insert = (promotion: Partial<Promotion>) =>
    model.create({
      label: 'Promo',
      type: PromotionType.PERCENTAGE,
      value: 10,
      startsAt: new Date('2026-01-01T00:00:00Z'),
      ...promotion,
    });

  beforeEach(() => {
    model = createInMemoryModel<Promotion>(
      Promotion.name,
      PromotionSchema,
    ).model;
    service = new PromotionsService(model);
  });

  afterEach(() => jest.restoreAllMocks());

  it('applique les promotions automatiques éligibles', async () => {
    await insert({ label: 'Réseau -10 %' });
    await insert({
      label: 'Livraison offerte',
      type: PromotionType.FREE_DELIVERY,
      restaurantId: RESTAURANT_ID,
    });
    await insert({
      label: 'Autre restaurant',
      restaurantId: OTHER_RESTAURANT_ID,
    });
    await insert({ label: 'Inactive', isActive: false });
    await insert({ label: 'Minimum', minimumItemsTotalCents: 5000 });

    const applied = await service.resolve(context);

    expect(applied).toEqual([
      expect.objectContaining({ label: 'Réseau -10 %', discountCents: 300 }),
      expect.objectContaining({
        label: 'Livraison offerte',
        discountCents: 250,
      }),
    ]);
  });

  it('applique un code promo, quelle que soit la casse saisie', async () => {
    await insert({
      code: 'BIENVENUE5',
      type: PromotionType.FIXED_AMOUNT,
      value: 500,
    });

    const applied = await service.resolve(context, ' bienvenue5 ');

    expect(applied).toEqual([
      expect.objectContaining({ code: 'BIENVENUE5', discountCents: 500 }),
    ]);
  });

  it('n’applique pas un code promo sans qu’il soit saisi', async () => {
    await insert({ code: 'SECRET' });

    await expect(service.resolve(context)).resolves.toEqual([]);
  });

  it('refuse un code inconnu', async () => {
    await expect(service.resolve(context, 'INCONNU')).rejects.toThrow(
      UnprocessableEntityException,
    );
  });

  it('refuse un code expiré en donnant la raison', async () => {
    await insert({ code: 'ETE2026', endsAt: new Date('2026-09-01T00:00:00Z') });

    await expect(service.resolve(context, 'ETE2026')).rejects.toThrow(
      /expirée/,
    );
  });
});
