import type { EmbeddingRunInfo, ExtractionItem } from '@enterprise-rag/shared';

export type UpsertOutcome = 'created' | 'updated' | 'unchanged';

export interface StoredDocumentInput {
  /** The source file id (relative POSIX path). */
  sourceDocumentId: string;
  title: string;
  path: string;
  fileType: string;
  sizeBytes: number;
  lastModifiedAtSource: Date;
  lastIngestedAt: Date;
  contentText: string;
  contentHash: string;
}

export interface StoredChunkInput {
  chunkIndex: number;
  content: string;
  tokenCount: number;
  sectionHint: string | null;
  charStart: number;
  charEnd: number;
}

export interface StoredChunkRef {
  id: string;
  content: string;
  /** model_name of the chunk's embedding row, or null when it has none. */
  embeddedModel: string | null;
}

export interface EmbeddingRow {
  chunkId: string;
  vector: number[];
  modelName: string;
  dimension: number;
}

export type RunStatus = 'succeeded' | 'partial' | 'failed';

export interface RunResult {
  completedAt: Date;
  status: RunStatus;
  totalDocuments: number;
  processedDocuments: number;
  errorCount: number;
  /** Stored in ingestion_runs.log (a data column, not application logging). */
  log: {
    items: ExtractionItem[];
    skippedCount: number;
    deactivatedDocuments: number;
    totalChunks: number;
    chunkedDocuments: number;
    embeddedChunks: number;
    skippedChunks: number;
    failedChunks: number;
    embedding: EmbeddingRunInfo;
    chunking?: { sizeChars: number; overlapChars: number; fingerprint: string };
    note?: string;
  };
}

/** Persistence boundary of the ingestion module; the PostgreSQL implementation is swapped for a fake in unit tests. */
export interface IngestionStore {
  /** Finds or creates the single local-folder data source row and returns its id. */
  ensureSource(): Promise<string>;
  /** Inserts an ingestion_runs row with status 'running' and returns its id. */
  startRun(sourceDbId: string, startedAt: Date): Promise<string>;
  upsertDocument(sourceDbId: string, doc: StoredDocumentInput): Promise<UpsertOutcome>;
  /** Marks documents of the source that are not in `presentIds` as inactive; returns how many changed. */
  deactivateMissing(sourceDbId: string, presentIds: string[]): Promise<number>;
  /** True when the document's chunked_hash differs from `chunkedHash` or is NULL (never chunked). */
  needsChunking(
    sourceDbId: string,
    sourceDocumentId: string,
    chunkedHash: string,
  ): Promise<boolean>;
  /** One transaction: delete the document's chunks, insert `chunks`, set documents.chunked_hash. */
  replaceChunks(
    sourceDbId: string,
    sourceDocumentId: string,
    chunkedHash: string,
    chunks: StoredChunkInput[],
  ): Promise<void>;
  /** The document's chunks (ordered by chunk_index) with the model of their embedding, if any. */
  listChunksForEmbedding(sourceDbId: string, sourceDocumentId: string): Promise<StoredChunkRef[]>;
  /** One transaction; upserts by chunk_id (one embedding per chunk). */
  saveEmbeddings(rows: EmbeddingRow[]): Promise<void>;
  finishRun(runId: string, result: RunResult): Promise<void>;
}
