import path from 'node:path';
import { loadConfig } from '..';

describe('loadConfig', () => {
  it('applies defaults', () => {
    expect(loadConfig({})).toEqual({
      port: 8080,
      nodeEnv: 'development',
      databaseUrl: undefined,
      documentsDir: expect.any(String),
      maxFileSizeBytes: 50 * 1024 * 1024,
    });
  });

  it('defaults documentsDir to <repo root>/documents', () => {
    const dir = loadConfig({}).documentsDir;
    expect(path.basename(dir)).toBe('documents');
    expect(path.isAbsolute(dir)).toBe(true);
    expect(path.basename(path.resolve(dir, '..', 'backend'))).toBe('backend');
  });

  it('reads DOCUMENTS_DIR when set', () => {
    expect(loadConfig({ DOCUMENTS_DIR: '/data/docs' }).documentsDir).toBe(
      path.resolve('/data/docs'),
    );
  });

  it('treats a blank DOCUMENTS_DIR as unset', () => {
    expect(loadConfig({ DOCUMENTS_DIR: '  ' }).documentsDir).toBe(loadConfig({}).documentsDir);
  });

  it('reads DATABASE_URL when set', () => {
    expect(loadConfig({ DATABASE_URL: 'postgres://u:p@localhost:5433/db' }).databaseUrl).toBe(
      'postgres://u:p@localhost:5433/db',
    );
  });

  it('treats a blank DATABASE_URL as unset', () => {
    expect(loadConfig({ DATABASE_URL: '  ' }).databaseUrl).toBeUndefined();
  });

  it('reads PORT and NODE_ENV', () => {
    const cfg = loadConfig({ PORT: '3000', NODE_ENV: 'production' });
    expect(cfg.port).toBe(3000);
    expect(cfg.nodeEnv).toBe('production');
  });

  it('defaults the max file size to 50 MB and honours INGESTION_MAX_FILE_MB', () => {
    expect(loadConfig({}).maxFileSizeBytes).toBe(50 * 1024 * 1024);
    expect(loadConfig({ INGESTION_MAX_FILE_MB: '2' }).maxFileSizeBytes).toBe(2 * 1024 * 1024);
    expect(loadConfig({ INGESTION_MAX_FILE_MB: '0.5' }).maxFileSizeBytes).toBe(512 * 1024);
  });

  it('falls back to 50 MB for blank, non-numeric, zero or negative INGESTION_MAX_FILE_MB', () => {
    for (const v of ['', '  ', 'abc', '0', '-5']) {
      expect(loadConfig({ INGESTION_MAX_FILE_MB: v }).maxFileSizeBytes).toBe(50 * 1024 * 1024);
    }
  });
});
