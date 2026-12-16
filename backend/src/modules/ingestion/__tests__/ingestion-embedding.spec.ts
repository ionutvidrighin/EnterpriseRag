import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../../../config';
import { FakeEmbeddingProvider, type ScriptedFailure } from '../embedding/fake-embedding-provider';
import { IngestionService } from '../ingestion-service';
import type {
  EmbeddingRow,
  IngestionStore,
  RunResult,
  StoredChunkInput,
  StoredChunkRef,
  StoredDocumentInput,
  UpsertOutcome,
} from '../persistence/ingestion-store';

class FakeStore implements IngestionStore {
  docs = new Map<string, StoredDocumentInput & { chunkedHash?: string }>();
  chunks = new Map<string, StoredChunkRef[]>();
  runs = new Map<string, RunResult | undefined>();
  private seq = 0;
  async ensureSource(): Promise<string> {
    return 'src-1';
  }
  async startRun(): Promise<string> {
    const id = `run-${this.runs.size + 1}`;
    this.runs.set(id, undefined);
    return id;
  }
  async upsertDocument(_s: string, doc: StoredDocumentInput): Promise<UpsertOutcome> {
    const old = this.docs.get(doc.sourceDocumentId);
    this.docs.set(doc.sourceDocumentId, { ...doc, chunkedHash: old?.chunkedHash });
    return old === undefined
      ? 'created'
      : old.contentHash === doc.contentHash
        ? 'unchanged'
        : 'updated';
  }
  async deactivateMissing(): Promise<number> {
    return 0;
  }
  async needsChunking(_s: string, id: string, hash: string): Promise<boolean> {
    return this.docs.get(id)?.chunkedHash !== hash;
  }
  async replaceChunks(
    _s: string,
    id: string,
    hash: string,
    chunks: StoredChunkInput[],
  ): Promise<void> {
    this.chunks.set(
      id,
      chunks.map((c) => ({
        id: `chunk-${(this.seq += 1)}`,
        content: c.content,
        embeddedModel: null,
      })),
    );
    const doc = this.docs.get(id);
    if (doc) doc.chunkedHash = hash;
  }
  async listChunksForEmbedding(_s: string, id: string): Promise<StoredChunkRef[]> {
    return this.chunks.get(id) ?? [];
  }
  saved = 0;
  async saveEmbeddings(rows: EmbeddingRow[]): Promise<void> {
    for (const list of this.chunks.values()) {
      for (const c of list) {
        if (rows.some((r) => r.chunkId === c.id)) c.embeddedModel = rows[0].modelName;
      }
    }
    this.saved += rows.length;
  }
  async finishRun(runId: string, result: RunResult): Promise<void> {
    this.runs.set(runId, result);
  }
}

let tmp: string;
beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'rag-emb-'));
});
afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

const text = (tag: string): string =>
  Array.from({ length: 60 }, (_, i) => `${tag} sentence ${i} for embedding tests.`).join(' ');

const serviceFor = (store?: FakeStore, provider?: FakeEmbeddingProvider) =>
  new IngestionService(
    {
      config: loadConfig({
        DOCUMENTS_DIR: tmp,
        CHUNK_SIZE_CHARS: '500',
        EMBEDDING_BATCH_SIZE: '100',
        EMBEDDING_MAX_RETRIES: '0',
      }),
    },
    undefined,
    store,
    provider,
  );

const failing = (
  code: ScriptedFailure['code'],
  from = 0,
  count = 1,
): Record<number, ScriptedFailure> =>
  Object.fromEntries(Array.from({ length: count }, (_, i) => [from + i, { code }]));

describe('ingestion embedding step (fake store and provider)', () => {
  it('embeds chunks after chunking and reports counts per item, run and log', async () => {
    await fs.writeFile(path.join(tmp, 'a.txt'), text('alpha'));
    await fs.writeFile(path.join(tmp, 'b.txt'), text('beta'));
    const store = new FakeStore();
    const provider = new FakeEmbeddingProvider();
    const summary = await serviceFor(store, provider).runIngestion();
    expect(summary.status).toBe('succeeded');
    expect(summary.embeddedChunks).toBe(summary.totalChunks);
    expect(summary).toMatchObject({
      skippedChunks: 0,
      failedChunks: 0,
      embedding: {
        status: 'completed',
        provider: 'fake',
        model: 'fake-sha256-1024',
        dimension: 1024,
      },
    });
    for (const item of summary.items) {
      expect(item).toMatchObject({ embeddingStatus: 'embedded', failedChunks: 0 });
      expect(item.embeddedChunks).toBe(item.chunkCount);
    }
    const log = store.runs.get('run-1')?.log;
    expect(log).toMatchObject({
      embeddedChunks: summary.totalChunks,
      embedding: { status: 'completed' },
    });
  });

  it('second run is unchanged with zero provider calls', async () => {
    await fs.writeFile(path.join(tmp, 'a.txt'), text('alpha'));
    const store = new FakeStore();
    const provider = new FakeEmbeddingProvider();
    const svc = serviceFor(store, provider);
    const first = await svc.runIngestion();
    const callsAfterFirst = provider.calls.length;
    const second = await svc.runIngestion();
    expect(provider.calls.length).toBe(callsAfterFirst);
    expect(second).toMatchObject({
      embeddedChunks: 0,
      skippedChunks: first.totalChunks,
      status: 'succeeded',
    });
    expect(second.items[0].embeddingStatus).toBe('unchanged');
  });

  it('re-embeds a changed document', async () => {
    const file = path.join(tmp, 'a.txt');
    await fs.writeFile(file, text('alpha'));
    const store = new FakeStore();
    const svc = serviceFor(store, new FakeEmbeddingProvider());
    await svc.runIngestion();
    await fs.writeFile(file, text('changed'));
    const second = await svc.runIngestion();
    expect(second.items[0]).toMatchObject({ embeddingStatus: 'embedded' });
    expect(second.embeddedChunks).toBe(second.totalChunks);
  });

  it('isolates a failing document: chunks stay, others embedded, run partial, errorCount unchanged', async () => {
    await fs.writeFile(path.join(tmp, 'a.txt'), text('alpha'));
    await fs.writeFile(path.join(tmp, 'b.txt'), text('beta'));
    const store = new FakeStore();
    const provider = new FakeEmbeddingProvider({ 0: { code: 'HTTP_ERROR', transient: false } });
    const summary = await serviceFor(store, provider).runIngestion();
    const [a, b] = summary.items;
    expect(a).toMatchObject({
      status: 'created',
      embeddingStatus: 'failed',
      embeddingFailureReason: 'EMBEDDING_FAILED',
    });
    expect(a.embeddingMessage).toBeTruthy();
    expect(b.embeddingStatus).toBe('embedded');
    expect(store.chunks.get('a.txt')?.length).toBeGreaterThan(0);
    expect(summary).toMatchObject({ status: 'partial', errorCount: 0 });
    expect(summary.failedChunks).toBe(a.failedChunks);
    expect(summary.embedding.status).toBe('partial');
  });

  it('stops after one provider call when the runtime is unavailable', async () => {
    await fs.writeFile(path.join(tmp, 'a.txt'), text('alpha'));
    await fs.writeFile(path.join(tmp, 'b.txt'), text('beta'));
    const store = new FakeStore();
    const provider = new FakeEmbeddingProvider(failing('UNAVAILABLE'));
    const summary = await serviceFor(store, provider).runIngestion();
    expect(provider.calls).toHaveLength(1);
    const [a, b] = summary.items;
    expect(a).toMatchObject({
      status: 'created',
      chunkStatus: 'chunked',
      embeddingStatus: 'failed',
    });
    expect(b).toMatchObject({
      status: 'created',
      chunkStatus: 'chunked',
      embeddingStatus: 'not_attempted',
    });
    expect(summary).toMatchObject({
      status: 'partial',
      errorCount: 0,
      embedding: { status: 'unavailable', errorCode: 'UNAVAILABLE' },
    });
    expect(store.runs.get('run-1')?.log.embedding.status).toBe('unavailable');
  });

  it('reports disabled embedding without an embedder and adds no embedding fields', async () => {
    await fs.writeFile(path.join(tmp, 'a.txt'), text('alpha'));
    const summary = await serviceFor(new FakeStore(), undefined).runIngestion();
    expect(summary.embedding.status).toBe('disabled');
    expect(summary.items[0].embeddingStatus).toBeUndefined();
    expect(summary).toMatchObject({ embeddedChunks: 0, status: 'succeeded' });
  });

  it('skips embedding without a store and never exposes chunk text', async () => {
    await fs.writeFile(path.join(tmp, 'a.txt'), text('alpha'));
    const provider = new FakeEmbeddingProvider();
    const summary = await serviceFor(undefined, provider).runIngestion();
    expect(provider.calls).toHaveLength(0);
    expect(summary.embedding.status).toBe('disabled');

    const store = new FakeStore();
    const full = await serviceFor(store, new FakeEmbeddingProvider()).runIngestion();
    const json = JSON.stringify(full);
    expect(json).not.toContain('sentence 40 for embedding');
  });
});
