import type { AppModule, ModuleFactory } from '../module';
import { IngestionController } from './ingestion-controller';
import { createIngestionRoutes } from './ingestion-routes';
import { IngestionService } from './ingestion-service';

export const createIngestionModule: ModuleFactory = (ctx): AppModule => {
  const controller = new IngestionController(new IngestionService(ctx));
  return {
    name: 'ingestion',
    router: createIngestionRoutes(controller),
    getHealth: () => controller.getHealth(),
  };
};
