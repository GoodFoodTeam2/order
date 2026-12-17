import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { HealthReport, HealthService } from './health.service';

/** Santé du service, sans authentification (Kong, orchestrateur). */
@ApiTags('Santé')
@Controller({ path: 'health', version: '1' })
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get()
  @ApiOperation({
    summary: 'État du service',
    description: '200 si le service et sa base répondent, 503 sinon.',
  })
  @ApiOkResponse({ description: '`{"status":"up","database":"up"}`' })
  @ApiServiceUnavailableResponse({ description: 'Base de données injoignable' })
  async check(): Promise<HealthReport> {
    const report = await this.healthService.check();
    if (report.status !== 'up') {
      // Format d'erreur commun aux services : {"statusCode", "message", "error"}
      throw new ServiceUnavailableException('Base de données injoignable');
    }
    return report;
  }
}
