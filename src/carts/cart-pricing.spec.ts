import { BadRequestException } from '@nestjs/common';
import {
  BACON,
  BURGER,
  CHEDDAR,
  FRIES,
  ONIONS_OUT_OF_STOCK,
  RARE,
  WELL_DONE,
} from '../../test/utils/catalogue-fixtures';
import { lineKey, resolveChoices, unitPriceCents } from './cart-pricing';

describe('resolveChoices', () => {
  it('retient les choix valides avec leur prix et leur option', () => {
    expect(resolveChoices(BURGER, [BACON, RARE])).toEqual([
      expect.objectContaining({
        optionLabel: 'Cuisson',
        choiceId: RARE,
        priceDeltaCents: 0,
      }),
      expect.objectContaining({
        optionLabel: 'Suppléments',
        choiceId: BACON,
        label: 'Bacon',
        priceDeltaCents: 150,
      }),
    ]);
  });

  it('accepte un produit sans option et sans choix', () => {
    expect(resolveChoices(FRIES, [])).toEqual([]);
  });

  it.each([
    ['option obligatoire absente', [BACON]],
    ['trop de choix pour une option', [RARE, WELL_DONE]],
    ['plus de suppléments que le maximum', [RARE, BACON, CHEDDAR, BACON]],
    ['choix indisponible', [RARE, ONIONS_OUT_OF_STOCK]],
    ['choix inconnu', [RARE, '01a181f2-ffff-7000-8000-000000000000']],
    ['choix en double', [RARE, BACON, BACON]],
  ])('refuse : %s', (_case, choiceIds) => {
    expect(() => resolveChoices(BURGER, choiceIds)).toThrow(
      BadRequestException,
    );
  });
});

describe('unitPriceCents', () => {
  it('ajoute les suppléments au prix du produit', () => {
    expect(
      unitPriceCents(1190, [
        { priceDeltaCents: 150 },
        { priceDeltaCents: 100 },
      ]),
    ).toBe(1440);
  });
});

describe('lineKey', () => {
  it('ne dépend pas de l’ordre des choix', () => {
    expect(lineKey('p', [{ choiceId: 'b' }, { choiceId: 'a' }])).toBe(
      lineKey('p', [{ choiceId: 'a' }, { choiceId: 'b' }]),
    );
  });

  it('distingue deux compositions différentes', () => {
    expect(lineKey('p', [{ choiceId: 'a' }])).not.toBe(
      lineKey('p', [{ choiceId: 'b' }]),
    );
  });
});
