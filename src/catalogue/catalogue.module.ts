import { Module } from '@nestjs/common';
import { CatalogueClient } from './catalogue.client';

@Module({
  providers: [CatalogueClient],
  exports: [CatalogueClient],
})
export class CatalogueModule {}
