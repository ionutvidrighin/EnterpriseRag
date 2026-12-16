import express from 'express';
import { API_BASE_PATH } from '@enterprise-rag/shared';
import { routes } from './routes';
import { errorHandler } from './middleware/error-handler';

export const createApp = (): express.Express => {
  const app = express();
  app.use(express.json());
  app.use(API_BASE_PATH, routes);
  app.use(errorHandler);
  return app;
};

export const app = createApp();
