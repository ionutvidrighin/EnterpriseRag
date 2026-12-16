import type { QueryRunner } from 'typeorm';
import { migrations } from '../migrations';
import { InitialSchema1765900000000 } from '../migrations/1765900000000-initial-schema';
import { LocalFolderIngestion1766000000000 } from '../migrations/1766000000000-local-folder-ingestion';
import { DocumentChunkMetadata1766100000000 } from '../migrations/1766100000000-document-chunk-metadata';

const run = async (dir: 'up' | 'down'): Promise<string[]> => {
  const sql: string[] = [];
  const qr = { query: jest.fn(async (q: string) => void sql.push(q)) } as unknown as QueryRunner;
  await new InitialSchema1765900000000()[dir](qr);
  return sql;
};

const tables = [
  'users',
  'data_source_configurations',
  'documents',
  'document_chunks',
  'embeddings',
  'ingestion_runs',
  'queries',
  'query_citations',
];

describe('initial schema migration', () => {
  it('is registered with a stable name', () => {
    expect(migrations).toHaveLength(3);
    expect(new migrations[0]().name).toBe('InitialSchema1765900000000');
  });

  it('creates the extension first, then all eight tables in order', async () => {
    const sql = await run('up');
    expect(sql[0]).toMatch(/CREATE EXTENSION IF NOT EXISTS vector/);
    const created = sql
      .map((s) => /CREATE TABLE (\w+)/.exec(s)?.[1])
      .filter((n): n is string => Boolean(n));
    expect(created).toEqual(tables);
  });

  it('defines a sized vector column and an hnsw cosine index', async () => {
    const all = (await run('up')).join('\n');
    expect(all).toMatch(/embedding vector\(1024\) NOT NULL/);
    expect(all).toMatch(/USING hnsw \(embedding vector_cosine_ops\)/);
  });

  it('creates every required index', async () => {
    const all = (await run('up')).join('\n');
    for (const name of [
      'idx_users_upn',
      'idx_dsc_tenant_site',
      'idx_documents_source_doc',
      'idx_documents_last_modified',
      'idx_documents_active',
      'idx_chunks_doc_index',
      'idx_embeddings_embedding',
      'idx_ingestion_runs_source',
      'idx_queries_user_created',
      'idx_citations_query_rank',
    ]) {
      expect(all).toContain(name);
    }
  });

  it('down drops all eight tables in reverse order and keeps the extension', async () => {
    const sql = await run('down');
    const dropped = sql.map((s) => /DROP TABLE IF EXISTS (\w+)/.exec(s)?.[1]);
    expect(dropped).toEqual([...tables].reverse());
    expect(sql.join('\n')).not.toMatch(/DROP EXTENSION/);
  });
});

const runLocal = async (dir: 'up' | 'down'): Promise<string[]> => {
  const sql: string[] = [];
  const qr = { query: jest.fn(async (q: string) => void sql.push(q)) } as unknown as QueryRunner;
  await new LocalFolderIngestion1766000000000()[dir](qr);
  return sql;
};

describe('local-folder ingestion migration', () => {
  it('is registered second, after the initial schema', () => {
    expect(new migrations[1]().name).toBe('LocalFolderIngestion1766000000000');
  });

  it('up allows local_folder, adds the content columns and a partial unique source index', async () => {
    const all = (await runLocal('up')).join('\n');
    expect(all).toMatch(/pg_constraint/);
    expect(all).toMatch(/CHECK \(type IN \('sharepoint', 'local_folder'\)\)/);
    expect(all).toMatch(/ADD COLUMN content_text TEXT, ADD COLUMN content_hash TEXT/);
    expect(all).toMatch(/idx_dsc_local_folder[\s\S]*WHERE type = 'local_folder'/);
    expect(all).not.toMatch(/NOT NULL/);
  });

  it('does not add a second unique index (idx_documents_source_doc already exists)', async () => {
    expect((await runLocal('up')).join('\n')).not.toMatch(/ON documents/);
  });

  it('down removes dependent rows first, then restores the original schema', async () => {
    const sql = await runLocal('down');
    const all = sql.join('\n');
    expect(sql.findIndex((s) => /DELETE FROM documents/.test(s))).toBeLessThan(
      sql.findIndex((s) => /DELETE FROM data_source_configurations/.test(s)),
    );
    expect(all).toMatch(/DROP INDEX IF EXISTS idx_dsc_local_folder/);
    expect(all).toMatch(/DROP COLUMN IF EXISTS content_hash, DROP COLUMN IF EXISTS content_text/);
    expect(all).toMatch(/CHECK \(type = 'sharepoint'\)/);
    expect(all).not.toMatch(/DROP TABLE/);
  });
});

const runChunk = async (dir: 'up' | 'down'): Promise<string[]> => {
  const sql: string[] = [];
  const qr = { query: jest.fn(async (q: string) => void sql.push(q)) } as unknown as QueryRunner;
  await new DocumentChunkMetadata1766100000000()[dir](qr);
  return sql;
};

describe('document chunk metadata migration', () => {
  it('is registered third', () => {
    expect(new migrations[2]().name).toBe('DocumentChunkMetadata1766100000000');
  });

  it('up only adds nullable columns', async () => {
    const all = (await runChunk('up')).join('\n');
    expect(all).toMatch(/document_chunks ADD COLUMN IF NOT EXISTS char_start INTEGER/);
    expect(all).toMatch(/ADD COLUMN IF NOT EXISTS char_end INTEGER/);
    expect(all).toMatch(/documents ADD COLUMN IF NOT EXISTS chunked_hash TEXT/);
    expect(all).not.toMatch(/NOT NULL|DROP|DELETE/);
  });

  it('down drops only the three added columns', async () => {
    const all = (await runChunk('down')).join('\n');
    expect(all).toMatch(/DROP COLUMN IF EXISTS chunked_hash/);
    expect(all).toMatch(/DROP COLUMN IF EXISTS char_end, DROP COLUMN IF EXISTS char_start/);
    expect(all).not.toMatch(/DROP TABLE|DELETE/);
  });
});
