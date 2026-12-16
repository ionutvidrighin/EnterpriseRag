import type { QueryRunner } from 'typeorm';
import { migrations } from '../migrations';
import { InitialSchema1765900000000 } from '../migrations/1765900000000-initial-schema';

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
    expect(migrations).toHaveLength(1);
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
