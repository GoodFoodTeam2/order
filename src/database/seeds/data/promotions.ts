import { PromotionType } from '../../../promotions/promotion-type.enum';

/** Restaurants du seed du Catalogue (identifiants fixes partagés entre services). */
export const SEED_RESTAURANT_IDS = {
  smashCapitole: '01a181e3-dd36-735f-8c45-f1c0669670fe',
  comptoirOberkampf: '01a181e3-dd30-7db8-8a61-f34334033828',
} as const;

/**
 * Promotions de développement, aux identifiants fixes.
 * La gestion des promotions par les franchisés n'étant pas encore exposée, c'est
 * le moyen de tester leur application à la validation d'une commande.
 */
export const SEED_PROMOTIONS = [
  {
    _id: '01a1ca00-0000-7000-8000-000000000001',
    code: 'BIENVENUE10',
    label: '-10 % sur votre commande',
    type: PromotionType.PERCENTAGE,
    value: 10,
    restaurantId: null,
    minimumItemsTotalCents: 1500,
  },
  {
    _id: '01a1ca00-0000-7000-8000-000000000002',
    code: 'CINQEUROS',
    label: '5 € offerts dès 30 €',
    type: PromotionType.FIXED_AMOUNT,
    value: 500,
    restaurantId: null,
    minimumItemsTotalCents: 3000,
  },
  {
    _id: '01a1ca00-0000-7000-8000-000000000003',
    code: null,
    label: 'Livraison offerte dès 25 € chez Smash Capitole',
    type: PromotionType.FREE_DELIVERY,
    value: 0,
    restaurantId: SEED_RESTAURANT_IDS.smashCapitole,
    minimumItemsTotalCents: 2500,
  },
  {
    _id: '01a1ca00-0000-7000-8000-000000000004',
    code: 'OBERKAMPF2',
    label: '2 € offerts au Comptoir d’Oberkampf',
    type: PromotionType.FIXED_AMOUNT,
    value: 200,
    restaurantId: SEED_RESTAURANT_IDS.comptoirOberkampf,
    minimumItemsTotalCents: 0,
  },
];
