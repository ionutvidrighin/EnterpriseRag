import { Router } from 'express';
import type { HealthResponse } from '@enterprise-rag/shared';

export const routes = Router();

routes.get('/health', (_req, res) => {
  const body: HealthResponse = { status: 'ok' };
  res.json(body);
});
