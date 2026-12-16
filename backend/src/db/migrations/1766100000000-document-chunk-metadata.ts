import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Story 2.3 (chunking): additive columns, nothing existing is changed.
 * - document_chunks.char_start / char_end: offsets of the chunk inside documents.content_text
 *   (nullable so chunk rows created by other flows stay valid).
 * - documents.chunked_hash: fingerprint of content_hash + chunking configuration the current chunks were
 *   built from (NULL = never chunked).
 */
export const upStatements: string[] = [
  'ALTER TABLE document_chunks ADD COLUMN IF NOT EXISTS char_start INTEGER, ADD COLUMN IF NOT EXISTS char_end INTEGER',
  'ALTER TABLE documents ADD COLUMN IF NOT EXISTS chunked_hash TEXT',
];

/** Chunk rows are derived data; only the added columns are dropped. */
export const downStatements: string[] = [
  'ALTER TABLE documents DROP COLUMN IF EXISTS chunked_hash',
  'ALTER TABLE document_chunks DROP COLUMN IF EXISTS char_end, DROP COLUMN IF EXISTS char_start',
];

export class DocumentChunkMetadata1766100000000 implements MigrationInterface {
  name = 'DocumentChunkMetadata1766100000000';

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
