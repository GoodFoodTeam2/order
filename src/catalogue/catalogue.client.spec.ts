import { ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FRIES, RESTAURANT } from '../../test/utils/catalogue-fixtures';
import { CatalogueClient } from './catalogue.client';

function createClient(url = 'http://catalogue:3000/') {
  const values: Record<string, string> = { CATALOGUE_URL: url };
  return new CatalogueClient({
    get: (key: string) => values[key],
  } as unknown as ConfigService);
}

function mockFetch(response: Partial<Response> | Error) {
  return jest
    .spyOn(global, 'fetch')
    .mockImplementation(() =>
      response instanceof Error
        ? Promise.reject(response)
        : Promise.resolve(response as Response),
    );
}

describe('CatalogueClient', () => {
  afterEach(() => jest.restoreAllMocks());

  it('lit la fiche d’un produit dans le Catalogue', async () => {
    const fetchMock = mockFetch({
      ok: true,
      status: 200,
      json: () => Promise.resolve(FRIES),
    });

    await expect(
      createClient().getProduct(RESTAURANT.id, FRIES.id),
    ).resolves.toEqual(FRIES);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(
      `http://catalogue:3000/v1/restaurants/${RESTAURANT.id}/products/${FRIES.id}`,
    );
    // Délai maximal appliqué à chaque appel
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it.each([404, 400])(
    'renvoie null si le Catalogue répond %i',
    async (status) => {
      mockFetch({ ok: false, status });

      await expect(
        createClient().getRestaurant(RESTAURANT.id),
      ).resolves.toBeNull();
    },
  );

  it('renvoie 503 si le Catalogue est en erreur', async () => {
    mockFetch({ ok: false, status: 500 });

    await expect(createClient().getRestaurant(RESTAURANT.id)).rejects.toThrow(
      ServiceUnavailableException,
    );
  });

  it('renvoie 503 si le Catalogue est injoignable ou trop lent', async () => {
    mockFetch(new Error('The operation was aborted due to timeout'));

    await expect(createClient().getRestaurant(RESTAURANT.id)).rejects.toThrow(
      ServiceUnavailableException,
    );
  });
});
