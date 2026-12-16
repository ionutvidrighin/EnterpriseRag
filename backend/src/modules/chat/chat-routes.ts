import { Router } from 'express';
import type { ChatController } from './chat-controller';

// Health is served by the unified GET /api/health.
export const createChatRoutes = (controller: ChatController): Router => {
  const router = Router();
  router.post('/chat', controller.postChat);
  return router;
};
