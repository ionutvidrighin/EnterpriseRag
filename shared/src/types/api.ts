export interface ChatRequest {
  query: string;
}

export interface Citation {
  documentId: string;
  documentTitle: string;
  snippet?: string;
  path?: string;
  rank?: number;
}

export type ChatResultStatus = 'answered' | 'partial' | 'no_context' | 'error';

export interface ChatMeta {
  latencyMs: number;
  resultStatus: ChatResultStatus;
}

export interface ChatResponse {
  answer: string;
  citations: Citation[];
  meta: ChatMeta;
}

export interface ErrorResponse {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export interface ModuleHealth {
  status: 'ok' | 'degraded';
}

export interface HealthResponse {
  status: 'ok' | 'degraded';
  modules?: Record<string, ModuleHealth>;
}

export interface SourceDescriptor {
  id: string;
  type: 'local-folder';
  displayName: string;
}

export interface SourceFile {
  /** Relative POSIX path within the source. */
  id: string;
  name: string;
  relativePath: string;
  size: number;
  /** ISO 8601. */
  modifiedAt: string;
  /** Lowercase, no leading dot. */
  extension: string;
}

export interface SkippedFile {
  relativePath: string;
  reason: 'unsupported-extension' | 'hidden' | 'outside-root' | 'unreadable';
}

export interface SourceFilesResponse {
  source: SourceDescriptor;
  files: SourceFile[];
  skipped: SkippedFile[];
}

export type ExtractionFailureReason =
  | 'CORRUPT'
  | 'ENCRYPTED'
  | 'EMPTY_TEXT'
  | 'FILE_TOO_LARGE'
  | 'UNREADABLE'
  | 'EXTRACTION_FAILED'
  | 'PERSISTENCE_FAILED'
  | 'CHUNKING_FAILED';

/** In-memory extraction result, consumed in-process by the chunking story. */
export interface ExtractedDocument {
  /** The source file id (relative POSIX path). */
  id: string;
  name: string;
  relativePath: string;
  extension: string;
  size: number;
  /** ISO 8601. */
  modifiedAt: string;
  /** Normalised UTF-8 text, LF line endings. */
  text: string;
}

export interface ExtractionItem {
  id: string;
  relativePath: string;
  extension: string;
  /**
   * 'created' | 'updated' | 'unchanged' when the result was stored in PostgreSQL;
   * 'extracted' only when no database is configured (in-memory result).
   */
  status: 'extracted' | 'created' | 'updated' | 'unchanged' | 'failed';
  charCount?: number;
  /** Number of chunks the document's text splits into with the run's chunking configuration. */
  chunkCount?: number;
  /** 'chunked' when chunks were (re)written by this run, 'unchanged' when existing chunks were kept. */
  chunkStatus?: 'chunked' | 'unchanged';
  /** Embedding outcome for this document's chunks (absent when embedding is disabled). */
  embeddingStatus?: 'embedded' | 'unchanged' | 'failed' | 'not_attempted';
  /** Chunks embedded by this run. */
  embeddedChunks?: number;
  /** Chunks whose embedding failed in this run. */
  failedChunks?: number;
  embeddingFailureReason?: 'EMBEDDING_FAILED';
  /** Short generic text: no chunk content. */
  embeddingMessage?: string;
  preview?: string;
  text?: string;
  failureReason?: ExtractionFailureReason;
  /** Short generic text: no absolute paths, no stack traces. */
  message?: string;
}

export interface IngestionRunRequest {
  mode?: 'full';
  includeText?: boolean;
}

export interface EmbeddingRunInfo {
  status: 'completed' | 'partial' | 'unavailable' | 'disabled';
  provider: string;
  model: string;
  dimension: number;
  /** Set when status is 'unavailable': the systemic error code. */
  errorCode?: string;
}

export interface IngestionRunSummary {
  /** The persisted ingestion_runs id (a random UUID when no database is configured). */
  id: string;
  /** True when documents and the run were stored in PostgreSQL. */
  persisted: boolean;
  source: SourceDescriptor;
  mode: 'full';
  status: 'succeeded' | 'partial' | 'failed';
  /** ISO 8601. */
  startedAt: string;
  /** ISO 8601. */
  completedAt: string;
  totalDocuments: number;
  processedDocuments: number;
  errorCount: number;
  /** Stored documents no longer present in the source, marked inactive by this run. */
  deactivatedDocuments: number;
  /** Sum of chunkCount over all successfully chunked documents. */
  totalChunks: number;
  /** Documents whose chunks were (re)written by this run. */
  chunkedDocuments: number;
  /** Chunks embedded by this run. */
  embeddedChunks: number;
  /** Chunks that already had an embedding for the configured model. */
  skippedChunks: number;
  /** Chunks whose embedding failed (chunks not attempted after a systemic stop are not counted). */
  failedChunks: number;
  embedding: EmbeddingRunInfo;
  items: ExtractionItem[];
  skipped: SkippedFile[];
}
