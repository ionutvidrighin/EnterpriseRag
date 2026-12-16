import { Router } from 'express';
import type { ChatController } from './chat-controller';

// No endpoints yet; later epics add routes here. Health is served by the unified GET /api/health.
export const createChatRoutes = (_controller: ChatController): Router => Router();
