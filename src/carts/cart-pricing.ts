import { BadRequestException } from '@nestjs/common';
import { CatalogueProduct } from '../catalogue/catalogue.types';

export const MAX_ITEM_QUANTITY = 99;

export interface SelectedChoice {
  optionId: string;
  optionLabel: string;
  choiceId: string;
  label: string;
  priceDeltaCents: number;
}

/**
 * Vérifie les choix du client contre les options du produit (Catalogue) et renvoie
 * les choix retenus avec leur prix. Les règles sont celles du Catalogue : chaque option
 * accepte entre `minSelections` et `maxSelections` choix, tous disponibles.
 */
export function resolveChoices(
  product: CatalogueProduct,
  choiceIds: string[],
): SelectedChoice[] {
  if (new Set(choiceIds).size !== choiceIds.length) {
    throw new BadRequestException(
      'Un même choix est sélectionné plusieurs fois',
    );
  }

  const remaining = new Set(choiceIds);
  const selected: SelectedChoice[] = [];

  for (const option of product.options) {
    const picked = option.choices.filter((choice) => remaining.has(choice.id));
    picked.forEach((choice) => remaining.delete(choice.id));

    if (
      picked.length < option.minSelections ||
      picked.length > option.maxSelections
    ) {
      throw new BadRequestException(
        `L'option « ${option.label} » demande entre ${option.minSelections} et ${option.maxSelections} choix`,
      );
    }

    for (const choice of picked) {
      if (!choice.isAvailable) {
        throw new BadRequestException(
          `Le choix « ${choice.label} » n'est plus disponible`,
        );
      }
      selected.push({
        optionId: option.id,
        optionLabel: option.label,
        choiceId: choice.id,
        label: choice.label,
        priceDeltaCents: choice.priceDeltaCents,
      });
    }
  }

  if (remaining.size > 0) {
    throw new BadRequestException(
      `Choix inconnus pour ce produit : ${[...remaining].join(', ')}`,
    );
  }
  return selected;
}

/** Prix unitaire d'une ligne : prix du produit + suppléments des choix. */
export function unitPriceCents(
  basePriceCents: number,
  choices: Pick<SelectedChoice, 'priceDeltaCents'>[],
): number {
  return choices.reduce(
    (total, choice) => total + choice.priceDeltaCents,
    basePriceCents,
  );
}

/**
 * Deux lignes sont identiques si elles portent sur le même produit avec exactement
 * les mêmes choix (dans n'importe quel ordre) : on cumule alors les quantités.
 */
export function lineKey(
  productId: string,
  choices: Pick<SelectedChoice, 'choiceId'>[],
): string {
  return [productId, ...choices.map((choice) => choice.choiceId).sort()].join(
    '|',
  );
}
