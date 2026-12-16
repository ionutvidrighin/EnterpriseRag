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
      chunkSizeChars: 1500,
      chunkOverlapChars: 200,
      ollamaBaseUrl: 'http://localhost:11434',
      embeddingModel: 'bge-m3',
      embeddingProvider: 'ollama',
      embeddingBatchSize: 16,
      embeddingTimeoutMs: 120000,
      embeddingMaxRetries: 2,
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

  describe('chunking', () => {
    const chunking = (env: Record<string, string>) => {
      const c = loadConfig(env);
      return [c.chunkSizeChars, c.chunkOverlapChars];
    };

    it('defaults to 1500 / 200', () => {
      expect(chunking({})).toEqual([1500, 200]);
    });

    it('honours CHUNK_SIZE_CHARS and CHUNK_OVERLAP_CHARS', () => {
      expect(chunking({ CHUNK_SIZE_CHARS: '1000', CHUNK_OVERLAP_CHARS: '100' })).toEqual([
        1000, 100,
      ]);
      expect(chunking({ CHUNK_SIZE_CHARS: '800', CHUNK_OVERLAP_CHARS: '0' })).toEqual([800, 0]);
    });

    it('falls back to defaults for blank, non-numeric or non-integer values', () => {
      for (const v of ['', '  ', 'abc', '1.5', '-5', '1e3']) {
        expect(chunking({ CHUNK_SIZE_CHARS: v, CHUNK_OVERLAP_CHARS: v })).toEqual([1500, 200]);
      }
    });

    it('clamps the size to 200..6000', () => {
      expect(chunking({ CHUNK_SIZE_CHARS: '50' })[0]).toBe(200);
      expect(chunking({ CHUNK_SIZE_CHARS: '999999' })[0]).toBe(6000);
    });

    it('falls back when the overlap exceeds half of the size', () => {
      expect(chunking({ CHUNK_SIZE_CHARS: '1000', CHUNK_OVERLAP_CHARS: '501' })).toEqual([
        1000, 200,
      ]);
    });

    it('uses size / 2 when the default overlap no longer fits', () => {
      expect(chunking({ CHUNK_SIZE_CHARS: '300' })).toEqual([300, 150]);
      expect(chunking({ CHUNK_SIZE_CHARS: '200', CHUNK_OVERLAP_CHARS: 'x' })).toEqual([200, 100]);
    });
  });
  describe('embedding settings (Story 2.4)', () => {
    it('has defaults', () => {
      expect(loadConfig({})).toMatchObject({
        ollamaBaseUrl: 'http://localhost:11434',
        embeddingModel: 'bge-m3',
        embeddingProvider: 'ollama',
        embeddingBatchSize: 16,
        embeddingTimeoutMs: 120000,
        embeddingMaxRetries: 2,
      });
    });

    it('honours overrides', () => {
      expect(
        loadConfig({
          OLLAMA_BASE_URL: ' http://x:1 ',
          EMBEDDING_MODEL: 'other',
          EMBEDDING_PROVIDER: 'FAKE',
          EMBEDDING_BATCH_SIZE: '8',
          EMBEDDING_TIMEOUT_MS: '5000',
          EMBEDDING_MAX_RETRIES: '0',
        }),
      ).toMatchObject({
        ollamaBaseUrl: 'http://x:1',
        embeddingModel: 'other',
        embeddingProvider: 'fake',
        embeddingBatchSize: 8,
        embeddingTimeoutMs: 5000,
        embeddingMaxRetries: 0,
      });
    });

    it('falls back for blank or non-numeric values and unknown providers', () => {
      const c = loadConfig({
        OLLAMA_BASE_URL: ' ',
        EMBEDDING_MODEL: '',
        EMBEDDING_PROVIDER: 'openai',
        EMBEDDING_BATCH_SIZE: 'abc',
        EMBEDDING_TIMEOUT_MS: '1.5',
        EMBEDDING_MAX_RETRIES: '-1',
      });
      expect(c).toMatchObject({
        ollamaBaseUrl: 'http://localhost:11434',
        embeddingModel: 'bge-m3',
        embeddingProvider: 'ollama',
        embeddingBatchSize: 16,
        embeddingTimeoutMs: 120000,
        embeddingMaxRetries: 2,
      });
    });

    it('clamps numeric values', () => {
      expect(loadConfig({ EMBEDDING_BATCH_SIZE: '0' }).embeddingBatchSize).toBe(1);
      expect(loadConfig({ EMBEDDING_BATCH_SIZE: '999' }).embeddingBatchSize).toBe(64);
      expect(loadConfig({ EMBEDDING_TIMEOUT_MS: '10' }).embeddingTimeoutMs).toBe(1000);
      expect(loadConfig({ EMBEDDING_TIMEOUT_MS: '99999999' }).embeddingTimeoutMs).toBe(600000);
      expect(loadConfig({ EMBEDDING_MAX_RETRIES: '50' }).embeddingMaxRetries).toBe(5);
    });
  });
});
