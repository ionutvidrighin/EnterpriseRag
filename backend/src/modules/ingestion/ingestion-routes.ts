import { Router } from 'express';
import type { IngestionController } from './ingestion-controller';

// No endpoints yet; later epics add routes here. Health is served by the unified GET /api/health.
export const createIngestionRoutes = (_controller: IngestionController): Router => Router();
