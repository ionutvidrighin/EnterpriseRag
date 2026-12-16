import { Router } from 'express';
import type { IngestionController } from './ingestion-controller';

// Health is served by the unified GET /api/health.
export const createIngestionRoutes = (controller: IngestionController): Router => {
  const router = Router();
  router.get('/admin/source-files', controller.getSourceFiles);
  router.post('/admin/ingestion-runs', controller.postIngestionRun);
  return router;
};
