import { createChatModule } from './chat';
import { createIngestionModule } from './ingestion';
import type { AppModule, ModuleContext, ModuleFactory } from './module';

export type { AppModule, ModuleContext, ModuleFactory } from './module';

export const moduleFactories: ModuleFactory[] = [createIngestionModule, createChatModule];

export const createModules = (ctx: ModuleContext): AppModule[] =>
  moduleFactories.map((factory) => factory(ctx));
