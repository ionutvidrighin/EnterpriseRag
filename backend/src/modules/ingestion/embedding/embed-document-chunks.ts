import type { IngestionStore } from '../persistence/ingestion-store';
import { EmbeddingError, type EmbeddingProvider } from './embedding-provider';

export interface DocumentEmbeddingResult {
  embedded: number;
  skipped: number;
  failed: number;
  /** Set when a systemic error stopped embedding (no further provider calls should be made). */
  error?: EmbeddingError;
}

export interface EmbedDocumentChunksOptions {
  store: IngestionStore;
  provider: EmbeddingProvider;
  sourceDbId: string;
  sourceDocumentId: string;
  batchSize: number;
  maxRetries: number;
  sleep?: (ms: number) => Promise<void>;
}

const BACKOFF_MS = [500, 1500];
const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/** Embeds the document's chunks that have no embedding for the provider's model, batch by batch. */
export const embedDocumentChunks = async (
  options: EmbedDocumentChunksOptions,
): Promise<DocumentEmbeddingResult> => {
  const { store, provider, batchSize, maxRetries } = options;
  const sleep = options.sleep ?? defaultSleep;
  const chunks = await store.listChunksForEmbedding(options.sourceDbId, options.sourceDocumentId);
  const pending = chunks.filter((c) => c.embeddedModel !== provider.model);
  const result: DocumentEmbeddingResult = {
    embedded: 0,
    skipped: chunks.length - pending.length,
    failed: 0,
  };
  for (let i = 0; i < pending.length; i += batchSize) {
    const batch = pending.slice(i, i + batchSize);
    try {
      const vectors = await embedWithRetry(
        provider,
        batch.map((c) => c.content),
        maxRetries,
        sleep,
      );
      await store.saveEmbeddings(
        batch.map((c, n) => ({
          chunkId: c.id,
          vector: vectors[n],
          modelName: provider.model,
          dimension: provider.dimension,
        })),
      );
      result.embedded += batch.length;
    } catch (err) {
      if (err instanceof EmbeddingError && err.systemic) {
        // Chunks of this and later batches are not attempted; the caller marks the document failed.
        result.failed += pending.length - i;
        result.error = err;
        return result;
      }
      result.failed += batch.length;
    }
  }
  return result;
};

const embedWithRetry = async (
  provider: EmbeddingProvider,
  texts: string[],
  maxRetries: number,
  sleep: (ms: number) => Promise<void>,
): Promise<number[][]> => {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await provider.embed(texts);
    } catch (err) {
      const retriable = err instanceof EmbeddingError && err.transient && attempt < maxRetries;
      if (!retriable) throw err;
      await sleep(BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)]);
    }
  }
};
