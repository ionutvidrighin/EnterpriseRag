import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { createApp } from '../../../app';
import { loadConfig } from '../../../config';
import { buildMinimalDocx, buildMinimalPdf } from '../extraction/__tests__/fixtures';

let tmp: string;

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'rag-run-'));
});

afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

const appFor = (dir: string, extra: Record<string, string> = {}) =>
  createApp({ config: loadConfig({ DOCUMENTS_DIR: dir, ...extra }) });

const writeMixed = async (): Promise<void> => {
  await fs.writeFile(path.join(tmp, 'good.txt'), 'plain text content\r\nline two');
  await fs.writeFile(path.join(tmp, 'notes.md'), '# Notes\n\nbody');
  await fs.writeFile(path.join(tmp, 'doc.docx'), buildMinimalDocx(['Docx paragraph']));
  await fs.writeFile(path.join(tmp, 'doc.pdf'), buildMinimalPdf('Pdf sentence'));
  await fs.writeFile(path.join(tmp, 'broken.pdf'), crypto.randomBytes(200));
  await fs.writeFile(path.join(tmp, 'empty.txt'), '   \n');
  await fs.writeFile(path.join(tmp, 'tool.exe'), 'MZ');
};

describe('POST /api/admin/ingestion-runs', () => {
  it('returns a partial summary with per-file results and carries on after failures', async () => {
    await writeMixed();
    const res = await request(appFor(tmp)).post('/api/admin/ingestion-runs');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      mode: 'full',
      status: 'partial',
      totalDocuments: 6,
      processedDocuments: 4,
      errorCount: 2,
      source: { id: 'local-documents' },
      skipped: [{ relativePath: 'tool.exe', reason: 'unsupported-extension' }],
    });
    expect(res.body.id).toEqual(expect.any(String));
    expect(res.body.startedAt).toEqual(expect.any(String));
    const byId = Object.fromEntries(
      (res.body.items as { id: string; [k: string]: unknown }[]).map((i) => [i.id, i]),
    );
    expect(byId['broken.pdf']).toMatchObject({ status: 'failed', failureReason: 'CORRUPT' });
    expect(byId['empty.txt']).toMatchObject({ status: 'failed', failureReason: 'EMPTY_TEXT' });
    for (const id of ['good.txt', 'notes.md', 'doc.docx', 'doc.pdf']) {
      expect(byId[id]).toMatchObject({ status: 'extracted', charCount: expect.any(Number) });
      expect(byId[id].preview).toEqual(expect.any(String));
      expect(byId[id]).not.toHaveProperty('text');
    }
    expect(byId['doc.pdf'].preview).toContain('Pdf sentence');
    expect(byId['good.txt'].preview).toBe('plain text content\nline two');
    expect(JSON.stringify(res.body)).not.toContain(tmp);
  });

  it('includes the full text with includeText: true', async () => {
    await writeMixed();
    const res = await request(appFor(tmp)).post('/api/admin/ingestion-runs').send({
      includeText: true,
    });
    expect(res.status).toBe(200);
    const good = res.body.items.find((i: { id: string }) => i.id === 'good.txt');
    expect(good.text).toBe('plain text content\nline two');
  });

  it('rejects an invalid mode or includeText with 400', async () => {
    const a = await request(appFor(tmp))
      .post('/api/admin/ingestion-runs')
      .send({ mode: 'incremental' });
    expect(a.status).toBe(400);
    expect(a.body.error.code).toBe('VALIDATION_ERROR');
    const b = await request(appFor(tmp))
      .post('/api/admin/ingestion-runs')
      .send({ includeText: 'yes' });
    expect(b.status).toBe(400);
    const c = await request(appFor(tmp)).post('/api/admin/ingestion-runs').send([1]);
    expect(c.status).toBe(400);
  });

  it('marks files over the size limit as FILE_TOO_LARGE', async () => {
    await fs.writeFile(path.join(tmp, 'big.txt'), 'x'.repeat(1024 * 1024 + 1));
    await fs.writeFile(path.join(tmp, 'small.txt'), 'ok');
    const res = await request(appFor(tmp, { INGESTION_MAX_FILE_MB: '1' })).post(
      '/api/admin/ingestion-runs',
    );
    expect(res.body.status).toBe('partial');
    expect(res.body.items.find((i: { id: string }) => i.id === 'big.txt')).toMatchObject({
      status: 'failed',
      failureReason: 'FILE_TOO_LARGE',
    });
  });

  it('is failed when every file fails', async () => {
    await fs.writeFile(path.join(tmp, 'a.pdf'), crypto.randomBytes(50));
    await fs.writeFile(path.join(tmp, 'b.txt'), '');
    const res = await request(appFor(tmp)).post('/api/admin/ingestion-runs');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'failed', totalDocuments: 2, errorCount: 2 });
  });

  it('is succeeded with 0 documents for an empty folder', async () => {
    const res = await request(appFor(tmp)).post('/api/admin/ingestion-runs');
    expect(res.body).toMatchObject({
      status: 'succeeded',
      totalDocuments: 0,
      errorCount: 0,
      items: [],
    });
  });

  it('returns 404 for a missing folder and 503 for an unreadable one', async () => {
    const missing = await request(appFor(path.join(tmp, 'nope'))).post('/api/admin/ingestion-runs');
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('SOURCE_NOT_FOUND');
    await fs.writeFile(path.join(tmp, 'file.txt'), 'x');
    const notDir = await request(appFor(path.join(tmp, 'file.txt'))).post(
      '/api/admin/ingestion-runs',
    );
    expect(notDir.status).toBe(503);
    expect(notDir.body.error.code).toBe('SOURCE_UNAVAILABLE');
  });
});
