import { Type } from 'class-transformer';
import {
  IsDefined,
  IsEmail,
  IsISO31661Alpha2,
  IsISO8601,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPhoneNumber,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

export class AddressDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  line1: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  line2?: string;

  @IsString()
  @Matches(/^[0-9A-Z -]{3,10}$/i, { message: 'postalCode invalide' })
  postalCode: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  city: string;

  /** Code pays ISO 3166-1 alpha-2 (FR, BE, LU). */
  @IsISO31661Alpha2()
  countryIsoCode: string;

  /** Coordonnées de destination, à fournir ensemble si l'adresse a été localisée. */
  @ValidateIf(
    (address: AddressDto) =>
      address.latitude !== undefined || address.longitude !== undefined,
  )
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude?: number;

  @ValidateIf(
    (address: AddressDto) =>
      address.latitude !== undefined || address.longitude !== undefined,
  )
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude?: number;

  /** Indications pour le livreur (digicode, étage...). */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  instructions?: string;
}

/**
 * Coordonnées du client copiées dans la commande.
 * PROVISOIRE : fournies par le client en attendant qu'elles soient lues dans le service Auth.
 */
export class CustomerContactDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  firstName: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  lastName: string;

  @IsEmail()
  @MaxLength(254)
  email: string;

  /** Téléphone au format international E.164 (+33612345678). */
  @IsPhoneNumber()
  phone: string;
}

export class CreateOrderDto {
  // @ValidateNested ne rejette pas un champ absent : @IsDefined le rend obligatoire
  @IsDefined()
  @ValidateNested()
  @Type(() => CustomerContactDto)
  customer: CustomerContactDto;

  @IsDefined()
  @ValidateNested()
  @Type(() => AddressDto)
  shippingAddress: AddressDto;

  /** Adresse de facturation ; par défaut, l'adresse de livraison. */
  @IsOptional()
  @ValidateNested()
  @Type(() => AddressDto)
  billingAddress?: AddressDto;

  /** Code promo saisi par le client. */
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{2,40}$/, { message: 'promotionCode invalide' })
  promotionCode?: string;

  /**
   * Heure de livraison choisie : début d'un créneau renvoyé par la Livraison
   * (`GET /delivery/v1/restaurants/{restaurantId}/delivery-slots`, `startsAt`), en ISO 8601
   * avec fuseau. Absente : livraison dès que possible.
   */
  @IsOptional()
  @IsISO8601({ strict: true, strictSeparator: true })
  @Matches(/T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/, {
    message: 'requestedDeliveryAt doit préciser l’heure et le fuseau',
  })
  requestedDeliveryAt?: string;

  /** Remarque pour le restaurant. */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
