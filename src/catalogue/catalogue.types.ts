/**
 * Contrats de l'API publique du Catalogue (`/v1/restaurants/...`), limités aux champs
 * utilisés par la Commande. Montants en centimes.
 */

export interface CatalogueRestaurant {
  id: string;
  slug: string;
  name: string;
  currencyCode: string;
  deliveryFeeCents: number;
  minimumOrderCents: number;
}

export interface CatalogueOptionChoice {
  id: string;
  label: string;
  priceDeltaCents: number;
  isAvailable: boolean;
}

export interface CatalogueProductOption {
  id: string;
  label: string;
  minSelections: number;
  maxSelections: number;
  choices: CatalogueOptionChoice[];
}

export interface CatalogueProduct {
  id: string;
  name: string;
  priceCents: number;
  isAvailable: boolean;
  options: CatalogueProductOption[];
}
