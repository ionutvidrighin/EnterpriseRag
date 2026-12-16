import type { AppModule, ModuleFactory } from '../module';
import { createEmbeddingProvider } from './embedding/create-embedding-provider';
import { IngestionController } from './ingestion-controller';
import { createIngestionRoutes } from './ingestion-routes';
import { IngestionService } from './ingestion-service';
import { PostgresIngestionStore } from './persistence/postgres-ingestion-store';

export const createIngestionModule: ModuleFactory = (ctx): AppModule => {
  const controller = new IngestionController(
    new IngestionService(
      ctx,
      undefined,
      ctx.dataSource ? new PostgresIngestionStore(ctx.dataSource) : undefined,
      ctx.dataSource ? createEmbeddingProvider(ctx.config) : undefined,
    ),
  );
  return {
    name: 'ingestion',
    router: createIngestionRoutes(controller),
    getHealth: () => controller.getHealth(),
  };
};
