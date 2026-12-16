import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Initial schema, transcribed from docs/architecture.md > Database Schema.
 * Deliberate adjustments: gen_random_uuid() defaults, vector(1024) (BGE-M3),
 * HNSW cosine index instead of the illustrative ivfflat example.
 */
export const upStatements: string[] = [
  'CREATE EXTENSION IF NOT EXISTS vector',

  `CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    entra_object_id TEXT UNIQUE NOT NULL,
    upn TEXT NOT NULL,
    display_name TEXT NOT NULL,
    is_admin BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  'CREATE INDEX idx_users_upn ON users (upn)',

  `CREATE TABLE data_source_configurations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    type TEXT NOT NULL CHECK (type = 'sharepoint'),
    display_name TEXT NOT NULL,
    tenant_id TEXT NOT NULL,
    site_url TEXT NOT NULL,
    libraries JSONB NOT NULL,
    created_by_user_id UUID REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  'CREATE INDEX idx_dsc_tenant_site ON data_source_configurations (tenant_id, site_url)',

  `CREATE TABLE documents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    source_id UUID NOT NULL REFERENCES data_source_configurations(id),
    source_document_id TEXT NOT NULL,
    title TEXT NOT NULL,
    path TEXT NOT NULL,
    file_type TEXT NOT NULL,
    size_bytes BIGINT,
    last_modified_at_source TIMESTAMPTZ NOT NULL,
    last_ingested_at TIMESTAMPTZ NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  'CREATE UNIQUE INDEX idx_documents_source_doc ON documents (source_id, source_document_id)',
  'CREATE INDEX idx_documents_last_modified ON documents (last_modified_at_source)',
  'CREATE INDEX idx_documents_active ON documents (is_active)',

  `CREATE TABLE document_chunks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    chunk_index INTEGER NOT NULL,
    content TEXT NOT NULL,
    token_count INTEGER,
    section_hint TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  'CREATE UNIQUE INDEX idx_chunks_doc_index ON document_chunks (document_id, chunk_index)',

  `CREATE TABLE embeddings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    chunk_id UUID NOT NULL UNIQUE REFERENCES document_chunks(id) ON DELETE CASCADE,
    embedding vector(1024) NOT NULL,
    model_name TEXT NOT NULL,
    dimension INTEGER NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  'CREATE INDEX idx_embeddings_embedding ON embeddings USING hnsw (embedding vector_cosine_ops)',

  `CREATE TABLE ingestion_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    source_id UUID NOT NULL REFERENCES data_source_configurations(id),
    started_at TIMESTAMPTZ NOT NULL,
    completed_at TIMESTAMPTZ,
    status TEXT NOT NULL CHECK (status IN ('running', 'succeeded', 'failed', 'partial')),
    total_documents INTEGER,
    processed_documents INTEGER,
    error_count INTEGER,
    triggered_by_user_id UUID REFERENCES users(id),
    log JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  'CREATE INDEX idx_ingestion_runs_source ON ingestion_runs (source_id, started_at DESC)',

  `CREATE TABLE queries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id),
    normalized_query_hash TEXT,
    raw_query TEXT,
    response_latency_ms INTEGER,
    result_status TEXT NOT NULL CHECK (result_status IN ('answered', 'partial', 'no_context', 'error')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  'CREATE INDEX idx_queries_user_created ON queries (user_id, created_at DESC)',

  `CREATE TABLE query_citations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    query_id UUID NOT NULL REFERENCES queries(id) ON DELETE CASCADE,
    document_id UUID NOT NULL REFERENCES documents(id),
    chunk_id UUID NOT NULL REFERENCES document_chunks(id),
    rank INTEGER NOT NULL,
    similarity_score DOUBLE PRECISION,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  'CREATE INDEX idx_citations_query_rank ON query_citations (query_id, rank)',
];

/** Reverse dependency order. The vector extension is intentionally left in place. */
export const downStatements: string[] = [
  'DROP TABLE IF EXISTS query_citations',
  'DROP TABLE IF EXISTS queries',
  'DROP TABLE IF EXISTS ingestion_runs',
  'DROP TABLE IF EXISTS embeddings',
  'DROP TABLE IF EXISTS document_chunks',
  'DROP TABLE IF EXISTS documents',
  'DROP TABLE IF EXISTS data_source_configurations',
  'DROP TABLE IF EXISTS users',
];

export class InitialSchema1765900000000 implements MigrationInterface {
  name = 'InitialSchema1765900000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    for (const sql of upStatements) {
      await queryRunner.query(sql);
    }
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    for (const sql of downStatements) {
      await queryRunner.query(sql);
    }
  }
}
