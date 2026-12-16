import { Router } from 'express';
import type { HealthResponse, ModuleHealth } from '@enterprise-rag/shared';
import type { AppModule } from '../modules';

export const createRoutes = (modules: AppModule[]): Router => {
  const router = Router();

  for (const m of modules) {
    router.use(m.router);
  }

  router.get('/health', (_req, res) => {
    const statuses: Record<string, ModuleHealth> = {};
    for (const m of modules) {
      statuses[m.name] = m.getHealth();
    }
    const allOk = Object.values(statuses).every((h) => h.status === 'ok');
    const body: HealthResponse = { status: allOk ? 'ok' : 'degraded', modules: statuses };
    res.json(body);
  });

  return router;
};
