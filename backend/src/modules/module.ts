import type { Router } from 'express';
import type { ModuleHealth } from '@enterprise-rag/shared';
import type { AppConfig } from '../config';

export interface ModuleContext {
  config: AppConfig;
}

export interface AppModule {
  name: string;
  router: Router;
  getHealth(): ModuleHealth;
}

export type ModuleFactory = (ctx: ModuleContext) => AppModule;
