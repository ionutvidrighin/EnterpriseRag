/** Matches the `vector(1024)` column of the embeddings table. */
export const EMBEDDING_DIMENSION = 1024;

export type EmbeddingErrorCode =
  | 'UNAVAILABLE'
  | 'MODEL_NOT_FOUND'
  | 'DIMENSION_MISMATCH'
  | 'BAD_RESPONSE'
  | 'TIMEOUT'
  | 'HTTP_ERROR';

/** Systemic errors stop embedding for the rest of the run. */
const SYSTEMIC: ReadonlySet<EmbeddingErrorCode> = new Set([
  'UNAVAILABLE',
  'MODEL_NOT_FOUND',
  'DIMENSION_MISMATCH',
]);

export const EMBEDDING_GENERIC_MESSAGES: Record<EmbeddingErrorCode, string> = {
  UNAVAILABLE: 'The embedding runtime is unavailable',
  MODEL_NOT_FOUND: 'The embedding model is not available in the runtime',
  DIMENSION_MISMATCH: 'The embedding model returned vectors of an unexpected size',
  BAD_RESPONSE: 'The embedding runtime returned an invalid response',
  TIMEOUT: 'The embedding runtime timed out',
  HTTP_ERROR: 'The embedding runtime returned an error',
};

export class EmbeddingError extends Error {
  constructor(
    readonly code: EmbeddingErrorCode,
    readonly transient: boolean,
    message?: string,
  ) {
    super(message ?? EMBEDDING_GENERIC_MESSAGES[code]);
    this.name = 'EmbeddingError';
  }

  get systemic(): boolean {
    return SYSTEMIC.has(this.code);
  }
}

export interface EmbeddingProvider {
  readonly name: string;
  readonly model: string;
  readonly dimension: number;
  /** One vector per input, in order, each of length `dimension`; otherwise throws EmbeddingError. */
  embed(texts: string[]): Promise<number[][]>;
}
