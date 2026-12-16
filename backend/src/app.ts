import express from 'express';
import { API_BASE_PATH } from '@enterprise-rag/shared';
import { loadConfig } from './config';
import type { AppConfig } from './config';
import { errorHandler } from './middleware/error-handler';
import { createModules } from './modules';
import type { AppModule } from './modules';
import { createRoutes } from './routes';

export interface AppDependencies {
  config?: AppConfig;
  modules?: AppModule[];
}

export const createApp = (deps: AppDependencies = {}): express.Express => {
  const config = deps.config ?? loadConfig();
  const modules = deps.modules ?? createModules({ config });
  const app = express();
  app.use(express.json());
  app.use(API_BASE_PATH, createRoutes(modules));
  app.use(errorHandler);
  return app;
};

export const app = createApp();
