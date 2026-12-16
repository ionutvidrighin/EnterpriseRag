import type { DataSource } from 'typeorm';
import type { AppConfig } from '../config';
import { createDataSource } from './data-source';

/** Connects and applies pending migrations. Throws if DATABASE_URL is missing. */
export const initDatabase = async (config: Pick<AppConfig, 'databaseUrl'>): Promise<DataSource> => {
  if (!config.databaseUrl) {
    throw new Error(
      'DATABASE_URL is not set. Set it to a PostgreSQL connection string (see backend/.env.example).',
    );
  }
  const dataSource = createDataSource(config.databaseUrl);
  await dataSource.initialize();
  await dataSource.runMigrations();
  return dataSource;
};

export const closeDatabase = async (dataSource: DataSource): Promise<void> => {
  if (dataSource.isInitialized) {
    await dataSource.destroy();
  }
};
