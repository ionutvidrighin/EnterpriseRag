import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { createApp } from '../../../app';
import { loadConfig } from '../../../config';
import { IngestionController } from '../ingestion-controller';
import { createIngestionRoutes } from '../ingestion-routes';
import { IngestionService } from '../ingestion-service';
import type {
  IngestionStore,
  RunResult,
  StoredChunkRef,
  StoredDocumentInput,
  UpsertOutcome,
} from '../persistence/ingestion-store';

interface StoredDoc extends StoredDocumentInput {
  isActive: boolean;
  textWrites: number;
}

class FakeStore implements IngestionStore {
  docs = new Map<string, StoredDoc>();
  runs = new Map<string, { startedAt: Date; result?: RunResult }>();
  sourceCalls = 0;
  failFor = new Set<string>();
  failDeactivate = false;

  async ensureSource(): Promise<string> {
    this.sourceCalls += 1;
    return 'src-1';
  }

  async startRun(_sourceDbId: string, startedAt: Date): Promise<string> {
    const id = `run-${this.runs.size + 1}`;
    this.runs.set(id, { startedAt });
    return id;
  }

  async upsertDocument(_s: string, doc: StoredDocumentInput): Promise<UpsertOutcome> {
    if (this.failFor.has(doc.sourceDocumentId)) throw new Error('db down');
    const old = this.docs.get(doc.sourceDocumentId);
    const unchanged = old?.contentHash === doc.contentHash;
    this.docs.set(doc.sourceDocumentId, {
      ...doc,
      isActive: true,
      textWrites: (old?.textWrites ?? 0) + (unchanged ? 0 : 1),
      contentText: unchanged ? old.contentText : doc.contentText,
    });
    return old === undefined ? 'created' : unchanged ? 'unchanged' : 'updated';
  }

  async deactivateMissing(_s: string, presentIds: string[]): Promise<number> {
    if (this.failDeactivate) throw new Error('db down');
    let n = 0;
    for (const [id, d] of this.docs) {
      if (d.isActive && !presentIds.includes(id)) {
        d.isActive = false;
        n += 1;
      }
    }
    return n;
  }

  async needsChunking(): Promise<boolean> {
    return true;
  }

  async replaceChunks(): Promise<void> {
    // Chunk persistence is covered in ingestion-chunking.spec.ts.
  }

  async listChunksForEmbedding(): Promise<StoredChunkRef[]> {
    return [];
  }
  async saveEmbeddings(): Promise<void> {
    return;
  }
  async finishRun(runId: string, result: RunResult): Promise<void> {
    const run = this.runs.get(runId);
    if (run) run.result = result;
  }
}

let tmp: string;
beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'rag-persist-'));
});
afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

const serviceFor = (store: FakeStore, extra: Record<string, string> = {}) =>
  new IngestionService({ config: loadConfig({ DOCUMENTS_DIR: tmp, ...extra }) }, undefined, store);

const statusOf = (items: { id: string; status: string }[], id: string): string | undefined =>
  items.find((i) => i.id === id)?.status;

describe('ingestion persistence (fake store)', () => {
  it('creates documents and a finished run on the first pass', async () => {
    await fs.writeFile(path.join(tmp, 'a.txt'), 'alpha\r\nbeta');
    await fs.mkdir(path.join(tmp, 'sub'));
    await fs.writeFile(path.join(tmp, 'sub', 'b.md'), '# b');
    const store = new FakeStore();
    const summary = await serviceFor(store).runIngestion();
    expect(summary).toMatchObject({
      id: 'run-1',
      persisted: true,
      status: 'succeeded',
      totalDocuments: 2,
      processedDocuments: 2,
      deactivatedDocuments: 0,
    });
    expect(statusOf(summary.items, 'a.txt')).toBe('created');
    expect(statusOf(summary.items, 'sub/b.md')).toBe('created');
    const a = store.docs.get('a.txt');
    expect(a).toMatchObject({
      title: 'a.txt',
      path: 'a.txt',
      fileType: 'txt',
      contentText: 'alpha\nbeta',
      isActive: true,
    });
    expect(a?.contentHash).toMatch(/^[0-9a-f]{64}$/);
    expect(a?.lastModifiedAtSource).toBeInstanceOf(Date);
    const run = store.runs.get('run-1');
    expect(run?.result).toMatchObject({ status: 'succeeded', totalDocuments: 2, errorCount: 0 });
    expect(run?.result?.log.items).toHaveLength(2);
  });

  it('reports unchanged then updated on reruns, rewriting text only when it changed', async () => {
    const file = path.join(tmp, 'a.txt');
    await fs.writeFile(file, 'one');
    const store = new FakeStore();
    const svc = serviceFor(store);
    await svc.runIngestion();
    const second = await svc.runIngestion();
    expect(statusOf(second.items, 'a.txt')).toBe('unchanged');
    expect(store.docs.get('a.txt')?.textWrites).toBe(1);
    expect(store.docs.size).toBe(1);
    await fs.writeFile(file, 'two');
    const third = await svc.runIngestion();
    expect(statusOf(third.items, 'a.txt')).toBe('updated');
    expect(store.docs.get('a.txt')?.contentText).toBe('two');
    expect(store.runs.size).toBe(3);
  });

  it('marks documents that left the folder inactive, without deleting them', async () => {
    await fs.writeFile(path.join(tmp, 'a.txt'), 'one');
    await fs.writeFile(path.join(tmp, 'b.txt'), 'two');
    const store = new FakeStore();
    const svc = serviceFor(store);
    await svc.runIngestion();
    await fs.rm(path.join(tmp, 'b.txt'));
    const summary = await svc.runIngestion();
    expect(summary.deactivatedDocuments).toBe(1);
    expect(store.docs.get('b.txt')?.isActive).toBe(false);
    expect(store.docs.get('a.txt')?.isActive).toBe(true);
    expect(store.runs.get('run-2')?.result?.log.deactivatedDocuments).toBe(1);
  });

  it('treats a database failure on one file as that file only', async () => {
    await fs.writeFile(path.join(tmp, 'a.txt'), 'one');
    await fs.writeFile(path.join(tmp, 'b.txt'), 'two');
    const store = new FakeStore();
    store.failFor.add('a.txt');
    const summary = await serviceFor(store).runIngestion();
    expect(summary).toMatchObject({ status: 'partial', processedDocuments: 1, errorCount: 1 });
    expect(summary.items.find((i) => i.id === 'a.txt')).toMatchObject({
      status: 'failed',
      failureReason: 'PERSISTENCE_FAILED',
    });
    expect(JSON.stringify(summary)).not.toContain('db down');
    expect(store.docs.has('b.txt')).toBe(true);
    expect(store.runs.get('run-1')?.result?.status).toBe('partial');
  });

  it('records failed extractions in the run log and sets run status failed when all fail', async () => {
    await fs.writeFile(path.join(tmp, 'empty.txt'), '  ');
    const store = new FakeStore();
    const summary = await serviceFor(store).runIngestion();
    expect(summary.status).toBe('failed');
    expect(store.docs.size).toBe(0);
    const result = store.runs.get('run-1')?.result;
    expect(result).toMatchObject({ status: 'failed', errorCount: 1 });
    expect(result?.log.items[0]).toMatchObject({ failureReason: 'EMPTY_TEXT' });
  });

  it('makes the run partial when deactivation fails', async () => {
    await fs.writeFile(path.join(tmp, 'a.txt'), 'one');
    const store = new FakeStore();
    store.failDeactivate = true;
    const summary = await serviceFor(store).runIngestion();
    expect(summary.status).toBe('partial');
    expect(store.runs.get('run-1')?.result?.log.note).toBeDefined();
  });

  it('does not create a run when the source folder is missing', async () => {
    const store = new FakeStore();
    const svc = new IngestionService(
      { config: loadConfig({ DOCUMENTS_DIR: path.join(tmp, 'nope') }) },
      undefined,
      store,
    );
    await expect(svc.runIngestion()).rejects.toThrow();
    expect(store.runs.size).toBe(0);
  });

  it('exposes the run id and per-file status over HTTP, without text unless asked', async () => {
    await fs.writeFile(path.join(tmp, 'a.txt'), 'one');
    const store = new FakeStore();
    const config = loadConfig({ DOCUMENTS_DIR: tmp });
    const controller = new IngestionController(new IngestionService({ config }, undefined, store));
    const app = createApp({
      config,
      modules: [
        {
          name: 'ingestion',
          router: createIngestionRoutes(controller),
          getHealth: () => ({ status: 'ok' }),
        },
      ],
    });
    const res = await request(app).post('/api/admin/ingestion-runs');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: 'run-1', persisted: true });
    expect(res.body.items[0]).toMatchObject({ status: 'created' });
    expect(res.body.items[0]).not.toHaveProperty('text');
  });

  it('stays in-memory (status extracted, persisted false) without a store', async () => {
    await fs.writeFile(path.join(tmp, 'a.txt'), 'one');
    const summary = await new IngestionService({
      config: loadConfig({ DOCUMENTS_DIR: tmp }),
    }).runIngestion();
    expect(summary.persisted).toBe(false);
    expect(summary.items[0].status).toBe('extracted');
  });
});
