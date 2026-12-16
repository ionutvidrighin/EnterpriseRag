import type { ModuleHealth } from '@enterprise-rag/shared';
import type { IngestionService } from './ingestion-service';

export class IngestionController {
  constructor(private readonly service: IngestionService) {}

  getHealth(): ModuleHealth {
    return this.service.getHealth();
  }
}
