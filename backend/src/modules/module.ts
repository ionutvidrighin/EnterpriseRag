import type { Router } from 'express';
import type { DataSource } from 'typeorm';
import type { ModuleHealth } from '@enterprise-rag/shared';
import type { AppConfig } from '../config';

export interface ModuleContext {
  config: AppConfig;
  /** Initialised TypeORM DataSource; absent in unit tests that need no database. */
  dataSource?: DataSource;
}

export interface AppModule {
  name: string;
  router: Router;
  getHealth(): ModuleHealth;
}

export type ModuleFactory = (ctx: ModuleContext) => AppModule;
