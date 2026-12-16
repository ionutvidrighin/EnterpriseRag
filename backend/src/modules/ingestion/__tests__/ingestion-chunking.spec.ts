import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../../../config';
import { IngestionService } from '../ingestion-service';
import type {
  IngestionStore,
  RunResult,
  StoredChunkInput,
  StoredChunkRef,
  StoredDocumentInput,
  UpsertOutcome,
} from '../persistence/ingestion-store';

class FakeStore implements IngestionStore {
  docs = new Map<string, StoredDocumentInput & { isActive: boolean; chunkedHash?: string }>();
  chunks = new Map<string, StoredChunkInput[]>();
  runs = new Map<string, RunResult | undefined>();
  replaceCalls = 0;
  failChunksFor = new Set<string>();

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
    this.docs.set(doc.sourceDocumentId, { ...doc, isActive: true, chunkedHash: old?.chunkedHash });
    return old === undefined
      ? 'created'
      : old.contentHash === doc.contentHash
        ? 'unchanged'
        : 'updated';
  }
  async deactivateMissing(_s: string, present: string[]): Promise<number> {
    let n = 0;
    for (const [id, d] of this.docs) {
      if (d.isActive && !present.includes(id)) {
        d.isActive = false;
        n += 1;
      }
    }
    return n;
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
    if (this.failChunksFor.has(id)) throw new Error('db down');
    this.replaceCalls += 1;
    this.chunks.set(id, chunks);
    const doc = this.docs.get(id);
    if (doc) doc.chunkedHash = hash;
  }
  async listChunksForEmbedding(): Promise<StoredChunkRef[]> {
    return [];
  }
  async saveEmbeddings(): Promise<void> {
    return;
  }
  async finishRun(runId: string, result: RunResult): Promise<void> {
    this.runs.set(runId, result);
  }
}

let tmp: string;
beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'rag-chunk-'));
});
afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

const serviceFor = (store?: FakeStore, env: Record<string, string> = {}) =>
  new IngestionService({ config: loadConfig({ DOCUMENTS_DIR: tmp, ...env }) }, undefined, store);

const longText = (): string =>
  Array.from({ length: 80 }, (_, i) => `Sentence ${i} is here for chunking purposes.`).join(' ');

describe('ingestion chunking (fake store)', () => {
  it('chunks a new document with contiguous indexes and valid offsets', async () => {
    const text = longText();
    await fs.writeFile(path.join(tmp, 'a.txt'), text);
    const store = new FakeStore();
    const summary = await serviceFor(store, { CHUNK_SIZE_CHARS: '500' }).runIngestion();
    const stored = store.chunks.get('a.txt') ?? [];
    expect(stored.length).toBeGreaterThan(1);
    expect(stored.map((c) => c.chunkIndex)).toEqual(stored.map((_, i) => i));
    for (const c of stored) {
      expect(c.content).toBe(text.slice(c.charStart, c.charEnd));
      expect(c.content.length).toBeLessThanOrEqual(500);
    }
    const item = summary.items[0];
    expect(item).toMatchObject({ chunkCount: stored.length, chunkStatus: 'chunked' });
    expect(summary).toMatchObject({ totalChunks: stored.length, chunkedDocuments: 1 });
    expect(store.docs.get('a.txt')?.chunkedHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('records chunk totals and the chunking config in the run log', async () => {
    await fs.writeFile(path.join(tmp, 'a.txt'), longText());
    const store = new FakeStore();
    const summary = await serviceFor(store).runIngestion();
    const log = store.runs.get('run-1')?.log;
    expect(log).toMatchObject({
      totalChunks: summary.totalChunks,
      chunkedDocuments: 1,
      chunking: { sizeChars: 1500, overlapChars: 200, fingerprint: 'v1:1500:200' },
    });
  });

  it('does not re-chunk unchanged text with an unchanged config', async () => {
    await fs.writeFile(path.join(tmp, 'a.txt'), longText());
    const store = new FakeStore();
    const svc = serviceFor(store);
    const first = await svc.runIngestion();
    const second = await svc.runIngestion();
    expect(store.replaceCalls).toBe(1);
    expect(second.items[0]).toMatchObject({
      chunkStatus: 'unchanged',
      chunkCount: first.items[0].chunkCount,
    });
    expect(second).toMatchObject({ chunkedDocuments: 0, totalChunks: first.totalChunks });
  });

  it('replaces the chunks when the text changes', async () => {
    const file = path.join(tmp, 'a.txt');
    await fs.writeFile(file, longText());
    const store = new FakeStore();
    const svc = serviceFor(store);
    await svc.runIngestion();
    await fs.writeFile(file, 'Completely different short text.');
    const second = await svc.runIngestion();
    expect(store.replaceCalls).toBe(2);
    expect(store.chunks.get('a.txt')).toHaveLength(1);
    expect(second.items[0].chunkStatus).toBe('chunked');
  });

  it('re-chunks when only the chunking config changed', async () => {
    await fs.writeFile(path.join(tmp, 'a.txt'), longText());
    const store = new FakeStore();
    await serviceFor(store, { CHUNK_SIZE_CHARS: '1500' }).runIngestion();
    const before = store.chunks.get('a.txt')?.length ?? 0;
    const second = await serviceFor(store, { CHUNK_SIZE_CHARS: '500' }).runIngestion();
    expect(second.items[0]).toMatchObject({ status: 'unchanged', chunkStatus: 'chunked' });
    expect(store.chunks.get('a.txt')?.length ?? 0).toBeGreaterThan(before);
  });

  it('fails only the file whose chunks cannot be stored', async () => {
    await fs.writeFile(path.join(tmp, 'a.txt'), longText());
    await fs.writeFile(path.join(tmp, 'b.txt'), longText());
    const store = new FakeStore();
    store.failChunksFor.add('a.txt');
    const summary = await serviceFor(store).runIngestion();
    const byId = Object.fromEntries(summary.items.map((i) => [i.id, i]));
    expect(byId['a.txt']).toMatchObject({ status: 'failed', failureReason: 'CHUNKING_FAILED' });
    expect(byId['a.txt'].message).toEqual(expect.any(String));
    expect(byId['b.txt'].chunkStatus).toBe('chunked');
    expect(summary.status).toBe('partial');
    expect(store.docs.has('a.txt')).toBe(true);
    expect(summary.totalChunks).toBe(byId['b.txt'].chunkCount);
  });

  it('keeps the chunks of a deactivated document', async () => {
    await fs.writeFile(path.join(tmp, 'a.txt'), longText());
    await fs.writeFile(path.join(tmp, 'b.txt'), longText());
    const store = new FakeStore();
    const svc = serviceFor(store);
    await svc.runIngestion();
    await fs.rm(path.join(tmp, 'b.txt'));
    const second = await svc.runIngestion();
    expect(second.deactivatedDocuments).toBe(1);
    expect(store.docs.get('b.txt')?.isActive).toBe(false);
    expect(store.chunks.get('b.txt')?.length).toBeGreaterThan(0);
    expect(store.replaceCalls).toBe(2);
  });

  it('reports chunkCount without persisting anything when there is no store', async () => {
    await fs.writeFile(path.join(tmp, 'a.txt'), longText());
    const summary = await serviceFor(undefined).runIngestion();
    expect(summary.persisted).toBe(false);
    expect(summary.items[0].chunkCount).toBeGreaterThan(0);
    expect(summary.items[0].chunkStatus).toBeUndefined();
    expect(summary).toMatchObject({
      chunkedDocuments: 0,
      totalChunks: summary.items[0].chunkCount,
    });
  });
});
