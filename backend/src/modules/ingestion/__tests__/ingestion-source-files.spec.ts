import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { createApp } from '../../../app';
import { loadConfig } from '../../../config';

let tmp: string;

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'rag-api-'));
});

afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

const appFor = (dir: string) => createApp({ config: loadConfig({ DOCUMENTS_DIR: dir }) });

describe('GET /api/admin/source-files', () => {
  it('returns 200 with the files, skipped list and no absolute paths', async () => {
    await fs.writeFile(path.join(tmp, 'a.txt'), 'hello');
    await fs.writeFile(path.join(tmp, 'b.exe'), 'x');
    const res = await request(appFor(tmp)).get('/api/admin/source-files');
    expect(res.status).toBe(200);
    expect(res.body.source).toEqual({
      id: 'local-documents',
      type: 'local-folder',
      displayName: 'Local documents folder',
    });
    expect(res.body.files).toEqual([
      {
        id: 'a.txt',
        name: 'a.txt',
        relativePath: 'a.txt',
        size: 5,
        modifiedAt: expect.any(String),
        extension: 'txt',
      },
    ]);
    expect(res.body.skipped).toEqual([{ relativePath: 'b.exe', reason: 'unsupported-extension' }]);
    expect(JSON.stringify(res.body)).not.toContain(tmp);
  });

  it('returns 200 with an empty list for an empty folder', async () => {
    const res = await request(appFor(tmp)).get('/api/admin/source-files');
    expect(res.status).toBe(200);
    expect(res.body.files).toEqual([]);
  });

  it('returns 404 SOURCE_NOT_FOUND for a missing folder', async () => {
    const missing = path.join(tmp, 'missing');
    const res = await request(appFor(missing)).get('/api/admin/source-files');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: { code: 'SOURCE_NOT_FOUND', message: expect.any(String), details: expect.any(String) },
    });
    expect(JSON.stringify(res.body)).not.toContain(tmp);
  });

  it('returns 503 SOURCE_UNAVAILABLE when the root is a file', async () => {
    const file = path.join(tmp, 'f.txt');
    await fs.writeFile(file, 'x');
    const res = await request(appFor(file)).get('/api/admin/source-files');
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('SOURCE_UNAVAILABLE');
  });
});
