import path from 'node:path';

export interface AppConfig {
  port: number;
  nodeEnv: string;
  /** PostgreSQL DSN. Optional at type level so createApp() and tests need no database. */
  databaseUrl: string | undefined;
  /** Absolute path of the local document source folder. */
  documentsDir: string;
  /** Maximum size of a single document that is fetched and extracted, in bytes. */
  maxFileSizeBytes: number;
}

// __dirname is backend/src/config (ts) or backend/dist/config (built): three levels up is the repo root.
const defaultDocumentsDir = path.resolve(__dirname, '../../../documents');

const DEFAULT_MAX_FILE_MB = 50;

export const loadConfig = (env: NodeJS.ProcessEnv = process.env): AppConfig => {
  const port = Number(env.PORT);
  const databaseUrl = env.DATABASE_URL?.trim();
  const documentsDir = env.DOCUMENTS_DIR?.trim();
  const maxFileMb = Number(env.INGESTION_MAX_FILE_MB?.trim());
  return {
    port: Number.isInteger(port) && port > 0 ? port : 8080,
    nodeEnv: env.NODE_ENV ?? 'development',
    databaseUrl: databaseUrl ? databaseUrl : undefined,
    documentsDir: documentsDir ? path.resolve(documentsDir) : defaultDocumentsDir,
    maxFileSizeBytes: Math.floor(
      (Number.isFinite(maxFileMb) && maxFileMb > 0 ? maxFileMb : DEFAULT_MAX_FILE_MB) * 1024 * 1024,
    ),
  };
};
