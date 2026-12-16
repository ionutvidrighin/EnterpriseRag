import { embedDocumentChunks } from '../embed-document-chunks';
import { FakeEmbeddingProvider } from '../fake-embedding-provider';
import type {
  EmbeddingRow,
  IngestionStore,
  StoredChunkRef,
} from '../../persistence/ingestion-store';

class ChunkStore {
  saved: EmbeddingRow[][] = [];
  constructor(public chunks: StoredChunkRef[]) {}
  async listChunksForEmbedding(): Promise<StoredChunkRef[]> {
    return this.chunks;
  }
  async saveEmbeddings(rows: EmbeddingRow[]): Promise<void> {
    this.saved.push(rows);
    for (const r of rows) {
      const c = this.chunks.find((x) => x.id === r.chunkId);
      if (c) c.embeddedModel = r.modelName;
    }
  }
}

const chunks = (n: number, model: string | null = null): StoredChunkRef[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `c${i}`,
    content: `text ${i}`,
    embeddedModel: model,
  }));

const run = (
  store: ChunkStore,
  provider: FakeEmbeddingProvider,
  over: { batchSize?: number; maxRetries?: number } = {},
  sleeps: number[] = [],
) =>
  embedDocumentChunks({
    store: store as unknown as IngestionStore,
    provider,
    sourceDbId: 's',
    sourceDocumentId: 'd',
    batchSize: over.batchSize ?? 2,
    maxRetries: over.maxRetries ?? 2,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
  });

describe('embedDocumentChunks', () => {
  it('embeds all pending chunks in ordered batches, saving after each', async () => {
    const store = new ChunkStore(chunks(5));
    const provider = new FakeEmbeddingProvider();
    const r = await run(store, provider);
    expect(r).toEqual({ embedded: 5, skipped: 0, failed: 0 });
    expect(provider.calls).toEqual([['text 0', 'text 1'], ['text 2', 'text 3'], ['text 4']]);
    expect(store.saved.map((b) => b.length)).toEqual([2, 2, 1]);
    expect(store.saved[0][0]).toMatchObject({
      chunkId: 'c0',
      modelName: 'fake-sha256-1024',
      dimension: 1024,
    });
    expect(store.saved[0][0].vector).toHaveLength(1024);
  });

  it('skips chunks already embedded with the same model and re-embeds other models', async () => {
    const list = chunks(3);
    list[0].embeddedModel = 'fake-sha256-1024';
    list[1].embeddedModel = 'old-model';
    const store = new ChunkStore(list);
    const provider = new FakeEmbeddingProvider();
    const r = await run(store, provider, { batchSize: 10 });
    expect(r).toEqual({ embedded: 2, skipped: 1, failed: 0 });
    expect(provider.calls).toEqual([['text 1', 'text 2']]);
  });

  it('retries transient errors with backoff and then succeeds', async () => {
    const store = new ChunkStore(chunks(1));
    const provider = new FakeEmbeddingProvider({
      0: { code: 'TIMEOUT', transient: true },
      1: { code: 'HTTP_ERROR', transient: true },
    });
    const sleeps: number[] = [];
    const r = await run(store, provider, {}, sleeps);
    expect(r).toEqual({ embedded: 1, skipped: 0, failed: 0 });
    expect(sleeps).toEqual([500, 1500]);
    expect(provider.calls).toHaveLength(3);
  });

  it('counts a batch as failed when retries are exhausted and continues', async () => {
    const store = new ChunkStore(chunks(4));
    const provider = new FakeEmbeddingProvider({
      0: { code: 'TIMEOUT', transient: true },
      1: { code: 'TIMEOUT', transient: true },
      2: { code: 'TIMEOUT', transient: true },
    });
    const r = await run(store, provider);
    expect(r).toEqual({ embedded: 2, skipped: 0, failed: 2 });
    expect(r.error).toBeUndefined();
    expect(store.saved).toHaveLength(1);
    expect(store.saved[0].map((x) => x.chunkId)).toEqual(['c2', 'c3']);
  });

  it('does not retry non-transient errors', async () => {
    const store = new ChunkStore(chunks(2));
    const provider = new FakeEmbeddingProvider({ 0: { code: 'HTTP_ERROR', transient: false } });
    const sleeps: number[] = [];
    const r = await run(store, provider, { batchSize: 1 }, sleeps);
    expect(r).toMatchObject({ embedded: 1, failed: 1 });
    expect(sleeps).toEqual([]);
    expect(provider.calls).toHaveLength(2);
  });

  it.each(['UNAVAILABLE', 'MODEL_NOT_FOUND', 'DIMENSION_MISMATCH'] as const)(
    'stops immediately on systemic %s',
    async (code) => {
      const store = new ChunkStore(chunks(5));
      const provider = new FakeEmbeddingProvider({ 0: { code } });
      const r = await run(store, provider);
      expect(r.error?.code).toBe(code);
      expect(r).toMatchObject({ embedded: 0, failed: 5 });
      expect(provider.calls).toHaveLength(1);
      expect(store.saved).toHaveLength(0);
    },
  );

  it('is idempotent and resumes only the missing chunks', async () => {
    const store = new ChunkStore(chunks(4));
    const failing = new FakeEmbeddingProvider({ 1: { code: 'HTTP_ERROR', transient: false } });
    const first = await run(store, failing);
    expect(first).toMatchObject({ embedded: 2, failed: 2 });
    const provider = new FakeEmbeddingProvider();
    expect(await run(store, provider)).toEqual({ embedded: 2, skipped: 2, failed: 0 });
    expect(provider.calls).toEqual([['text 2', 'text 3']]);
    const again = new FakeEmbeddingProvider();
    expect(await run(store, again)).toEqual({ embedded: 0, skipped: 4, failed: 0 });
    expect(again.calls).toHaveLength(0);
  });
});
