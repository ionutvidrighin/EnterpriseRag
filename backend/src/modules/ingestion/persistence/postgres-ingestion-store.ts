import type { DataSource } from 'typeorm';
import type {
  EmbeddingRow,
  IngestionStore,
  RunResult,
  StoredChunkInput,
  StoredChunkRef,
  StoredDocumentInput,
  UpsertOutcome,
} from './ingestion-store';

const CHUNK_INSERT_BATCH = 200;
const MAX_EMBEDDING_ROWS = 64;

const LOCAL_SOURCE = {
  type: 'local_folder',
  displayName: 'Local documents folder',
  tenantId: 'local',
  siteUrl: 'local-folder',
};

export class PostgresIngestionStore implements IngestionStore {
  constructor(private readonly dataSource: DataSource) {}

  async ensureSource(): Promise<string> {
    await this.dataSource.query(
      `INSERT INTO data_source_configurations (type, display_name, tenant_id, site_url, libraries)
       VALUES ($1, $2, $3, $4, '[]'::jsonb)
       ON CONFLICT (tenant_id, site_url) WHERE type = 'local_folder' DO NOTHING`,
      [LOCAL_SOURCE.type, LOCAL_SOURCE.displayName, LOCAL_SOURCE.tenantId, LOCAL_SOURCE.siteUrl],
    );
    const rows: { id: string }[] = await this.dataSource.query(
      `SELECT id FROM data_source_configurations
       WHERE type = $1 AND tenant_id = $2 AND site_url = $3`,
      [LOCAL_SOURCE.type, LOCAL_SOURCE.tenantId, LOCAL_SOURCE.siteUrl],
    );
    return rows[0].id;
  }

  async startRun(sourceDbId: string, startedAt: Date): Promise<string> {
    const rows: { id: string }[] = await this.dataSource.query(
      `INSERT INTO ingestion_runs (source_id, started_at, status)
       VALUES ($1, $2, 'running') RETURNING id`,
      [sourceDbId, startedAt],
    );
    return rows[0].id;
  }

  async upsertDocument(sourceDbId: string, doc: StoredDocumentInput): Promise<UpsertOutcome> {
    return this.dataSource.transaction(async (em) => {
      const existing: { id: string; content_hash: string | null; has_text: boolean }[] =
        await em.query(
          `SELECT id, content_hash, content_text IS NOT NULL AS has_text FROM documents
           WHERE source_id = $1 AND source_document_id = $2 FOR UPDATE`,
          [sourceDbId, doc.sourceDocumentId],
        );
      if (existing.length === 0) {
        await em.query(
          `INSERT INTO documents (source_id, source_document_id, title, path, file_type, size_bytes,
             last_modified_at_source, last_ingested_at, is_active, content_text, content_hash)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, TRUE, $9, $10)`,
          [
            sourceDbId,
            doc.sourceDocumentId,
            doc.title,
            doc.path,
            doc.fileType,
            doc.sizeBytes,
            doc.lastModifiedAtSource,
            doc.lastIngestedAt,
            doc.contentText,
            doc.contentHash,
          ],
        );
        return 'created';
      }
      const row = existing[0];
      const unchanged = row.content_hash === doc.contentHash && row.has_text;
      await em.query(
        `UPDATE documents SET title = $2, path = $3, file_type = $4, size_bytes = $5,
           last_modified_at_source = $6, last_ingested_at = $7, is_active = TRUE,
           content_text = CASE WHEN $8 THEN content_text ELSE $9 END,
           content_hash = $10, updated_at = NOW()
         WHERE id = $1`,
        [
          row.id,
          doc.title,
          doc.path,
          doc.fileType,
          doc.sizeBytes,
          doc.lastModifiedAtSource,
          doc.lastIngestedAt,
          unchanged,
          doc.contentText,
          doc.contentHash,
        ],
      );
      return unchanged ? 'unchanged' : 'updated';
    });
  }

  async deactivateMissing(sourceDbId: string, presentIds: string[]): Promise<number> {
    const rows: { n: number }[] = await this.dataSource.query(
      `WITH changed AS (
         UPDATE documents SET is_active = FALSE, updated_at = NOW()
         WHERE source_id = $1 AND is_active = TRUE
           AND NOT (source_document_id = ANY($2::text[]))
         RETURNING 1
       ) SELECT COUNT(*)::int AS n FROM changed`,
      [sourceDbId, presentIds],
    );
    return rows[0].n;
  }

  async needsChunking(
    sourceDbId: string,
    sourceDocumentId: string,
    chunkedHash: string,
  ): Promise<boolean> {
    const rows: { chunked_hash: string | null }[] = await this.dataSource.query(
      `SELECT chunked_hash FROM documents WHERE source_id = $1 AND source_document_id = $2`,
      [sourceDbId, sourceDocumentId],
    );
    return rows.length === 0 || rows[0].chunked_hash !== chunkedHash;
  }

  async replaceChunks(
    sourceDbId: string,
    sourceDocumentId: string,
    chunkedHash: string,
    chunks: StoredChunkInput[],
  ): Promise<void> {
    await this.dataSource.transaction(async (em) => {
      const docs: { id: string }[] = await em.query(
        `SELECT id FROM documents WHERE source_id = $1 AND source_document_id = $2 FOR UPDATE`,
        [sourceDbId, sourceDocumentId],
      );
      if (docs.length === 0) throw new Error('Document not found');
      const documentId = docs[0].id;
      await em.query(`DELETE FROM document_chunks WHERE document_id = $1`, [documentId]);
      for (let i = 0; i < chunks.length; i += CHUNK_INSERT_BATCH) {
        const batch = chunks.slice(i, i + CHUNK_INSERT_BATCH);
        const params: unknown[] = [documentId];
        const tuples = batch.map((c) => {
          const base = params.length;
          params.push(c.chunkIndex, c.content, c.tokenCount, c.sectionHint, c.charStart, c.charEnd);
          return `($1, $${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6})`;
        });
        await em.query(
          `INSERT INTO document_chunks
             (document_id, chunk_index, content, token_count, section_hint, char_start, char_end)
           VALUES ${tuples.join(', ')}`,
          params,
        );
      }
      await em.query(`UPDATE documents SET chunked_hash = $2, updated_at = NOW() WHERE id = $1`, [
        documentId,
        chunkedHash,
      ]);
    });
  }

  async listChunksForEmbedding(
    sourceDbId: string,
    sourceDocumentId: string,
  ): Promise<StoredChunkRef[]> {
    const rows: { id: string; content: string; embedded_model: string | null }[] =
      await this.dataSource.query(
        `SELECT c.id, c.content, e.model_name AS embedded_model
         FROM document_chunks c
         JOIN documents d ON d.id = c.document_id
         LEFT JOIN embeddings e ON e.chunk_id = c.id
         WHERE d.source_id = $1 AND d.source_document_id = $2
         ORDER BY c.chunk_index`,
        [sourceDbId, sourceDocumentId],
      );
    return rows.map((r) => ({ id: r.id, content: r.content, embeddedModel: r.embedded_model }));
  }

  async saveEmbeddings(rows: EmbeddingRow[]): Promise<void> {
    if (rows.length === 0) return;
    if (rows.length > MAX_EMBEDDING_ROWS) throw new Error('Too many embedding rows per call');
    await this.dataSource.transaction(async (em) => {
      const params: unknown[] = [];
      const tuples = rows.map((r) => {
        const base = params.length;
        params.push(r.chunkId, `[${r.vector.join(',')}]`, r.modelName, r.dimension);
        return `($${base + 1}, $${base + 2}::vector, $${base + 3}, $${base + 4})`;
      });
      await em.query(
        `INSERT INTO embeddings (chunk_id, embedding, model_name, dimension)
         VALUES ${tuples.join(', ')}
         ON CONFLICT (chunk_id) DO UPDATE SET embedding = EXCLUDED.embedding,
           model_name = EXCLUDED.model_name, dimension = EXCLUDED.dimension, created_at = NOW()`,
        params,
      );
    });
  }

  async finishRun(runId: string, result: RunResult): Promise<void> {
    await this.dataSource.query(
      `UPDATE ingestion_runs SET completed_at = $2, status = $3, total_documents = $4,
         processed_documents = $5, error_count = $6, log = $7::jsonb
       WHERE id = $1`,
      [
        runId,
        result.completedAt,
        result.status,
        result.totalDocuments,
        result.processedDocuments,
        result.errorCount,
        JSON.stringify(result.log),
      ],
    );
  }
}
