import {
  CatalogueProduct,
  CatalogueRestaurant,
} from '../../src/catalogue/catalogue.types';

/** Données de test reprenant la forme des réponses du Catalogue. */
export const RESTAURANT: CatalogueRestaurant = {
  id: '01a181e3-dd36-735f-8c45-f1c0669670fe',
  slug: 'smash-capitole',
  name: 'Smash Capitole',
  currencyCode: 'EUR',
  deliveryFeeCents: 250,
  minimumOrderCents: 1000,
};

export const OTHER_RESTAURANT_ID = '01a181e3-dd37-7c11-9a2b-5d0e3c1f4a77';

export const BURGER: CatalogueProduct = {
  id: '01a181f2-0001-7000-8000-000000000001',
  name: 'Le Classic Smash',
  priceCents: 1190,
  isAvailable: true,
  options: [
    {
      id: '01a181f2-0002-7000-8000-000000000001',
      label: 'Cuisson',
      minSelections: 1,
      maxSelections: 1,
      choices: [
        {
          id: '01a181f2-0003-7000-8000-000000000001',
          label: 'À point',
          priceDeltaCents: 0,
          isAvailable: true,
        },
        {
          id: '01a181f2-0003-7000-8000-000000000002',
          label: 'Bien cuit',
          priceDeltaCents: 0,
          isAvailable: true,
        },
      ],
    },
    {
      id: '01a181f2-0002-7000-8000-000000000002',
      label: 'Suppléments',
      minSelections: 0,
      maxSelections: 2,
      choices: [
        {
          id: '01a181f2-0003-7000-8000-000000000003',
          label: 'Bacon',
          priceDeltaCents: 150,
          isAvailable: true,
        },
        {
          id: '01a181f2-0003-7000-8000-000000000004',
          label: 'Cheddar',
          priceDeltaCents: 100,
          isAvailable: true,
        },
        {
          id: '01a181f2-0003-7000-8000-000000000005',
          label: 'Oignons frits',
          priceDeltaCents: 80,
          isAvailable: false,
        },
      ],
    },
  ],
};

export const RARE = BURGER.options[0].choices[0].id;
export const WELL_DONE = BURGER.options[0].choices[1].id;
export const BACON = BURGER.options[1].choices[0].id;
export const CHEDDAR = BURGER.options[1].choices[1].id;
export const ONIONS_OUT_OF_STOCK = BURGER.options[1].choices[2].id;

export const FRIES: CatalogueProduct = {
  id: '01a181f2-0001-7000-8000-000000000002',
  name: 'Frites maison',
  priceCents: 350,
  isAvailable: true,
  options: [],
};

export const OUT_OF_STOCK: CatalogueProduct = {
  id: '01a181f2-0001-7000-8000-000000000003',
  name: 'Tiramisu',
  priceCents: 550,
  isAvailable: false,
  options: [],
};

export const PRODUCTS = [BURGER, FRIES, OUT_OF_STOCK];

/** Double du CatalogueClient : répond à partir des données ci-dessus. */
export class FakeCatalogueClient {
  getRestaurant(restaurantId: string): Promise<CatalogueRestaurant | null> {
    return Promise.resolve(restaurantId === RESTAURANT.id ? RESTAURANT : null);
  }

  getProduct(
    restaurantId: string,
    productId: string,
  ): Promise<CatalogueProduct | null> {
    if (restaurantId !== RESTAURANT.id) {
      return Promise.resolve(null);
    }
    return Promise.resolve(
      PRODUCTS.find((product) => product.id === productId) ?? null,
    );
  }
}
