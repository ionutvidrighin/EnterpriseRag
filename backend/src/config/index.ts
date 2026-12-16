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
  /** Maximum chunk length in characters (CHUNK_SIZE_CHARS, clamped to 200..6000). */
  chunkSizeChars: number;
  /** Maximum overlap between consecutive chunks in characters (CHUNK_OVERLAP_CHARS, 0..size/2). */
  chunkOverlapChars: number;
}

// __dirname is backend/src/config (ts) or backend/dist/config (built): three levels up is the repo root.
const defaultDocumentsDir = path.resolve(__dirname, '../../../documents');

const DEFAULT_MAX_FILE_MB = 50;
const DEFAULT_CHUNK_SIZE = 1500;
const DEFAULT_CHUNK_OVERLAP = 200;
const MIN_CHUNK_SIZE = 200;
// 6000 characters keeps a chunk under BGE-M3's 8192-token window even at 1 token per character.
const MAX_CHUNK_SIZE = 6000;

const parseNonNegativeInt = (raw: string | undefined): number | undefined => {
  const v = raw?.trim();
  return v && /^\d+$/.test(v) ? Number(v) : undefined;
};

const loadChunking = (env: NodeJS.ProcessEnv): { size: number; overlap: number } => {
  const rawSize = parseNonNegativeInt(env.CHUNK_SIZE_CHARS);
  const size =
    rawSize === undefined
      ? DEFAULT_CHUNK_SIZE
      : Math.min(MAX_CHUNK_SIZE, Math.max(MIN_CHUNK_SIZE, rawSize));
  const maxOverlap = Math.floor(size / 2);
  const rawOverlap = parseNonNegativeInt(env.CHUNK_OVERLAP_CHARS);
  const overlap =
    rawOverlap !== undefined && rawOverlap <= maxOverlap
      ? rawOverlap
      : Math.min(DEFAULT_CHUNK_OVERLAP, maxOverlap);
  return { size, overlap };
};

export const loadConfig = (env: NodeJS.ProcessEnv = process.env): AppConfig => {
  const port = Number(env.PORT);
  const databaseUrl = env.DATABASE_URL?.trim();
  const documentsDir = env.DOCUMENTS_DIR?.trim();
  const maxFileMb = Number(env.INGESTION_MAX_FILE_MB?.trim());
  const chunking = loadChunking(env);
  return {
    port: Number.isInteger(port) && port > 0 ? port : 8080,
    nodeEnv: env.NODE_ENV ?? 'development',
    databaseUrl: databaseUrl ? databaseUrl : undefined,
    documentsDir: documentsDir ? path.resolve(documentsDir) : defaultDocumentsDir,
    maxFileSizeBytes: Math.floor(
      (Number.isFinite(maxFileMb) && maxFileMb > 0 ? maxFileMb : DEFAULT_MAX_FILE_MB) * 1024 * 1024,
    ),
    chunkSizeChars: chunking.size,
    chunkOverlapChars: chunking.overlap,
  };
};
