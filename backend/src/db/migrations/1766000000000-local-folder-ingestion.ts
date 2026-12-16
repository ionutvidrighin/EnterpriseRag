import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Story 2.2 (persistence): additive changes so the local-folder ingestion can store extracted text.
 * - data_source_configurations.type also accepts 'local_folder' (the SharePoint stand-in for the MVP demo).
 * - documents.content_text / content_hash (nullable: rows created by other flows have neither).
 * - A partial unique index so the single local-folder source row is found-or-created deterministically.
 * The UNIQUE (source_id, source_document_id) requirement is already met by idx_documents_source_doc
 * from the initial schema, so no second unique index is added.
 */
const LOCAL_SOURCES = `(SELECT id FROM data_source_configurations WHERE type = 'local_folder')`;

/** Drops whatever CHECK on data_source_configurations restricts "type" (name found via the catalog). */
const dropTypeCheck = `DO $$
DECLARE c RECORD;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'data_source_configurations'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%type%'
  LOOP
    EXECUTE format('ALTER TABLE data_source_configurations DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$`;

export const upStatements: string[] = [
  dropTypeCheck,
  `ALTER TABLE data_source_configurations
     ADD CONSTRAINT data_source_configurations_type_check
     CHECK (type IN ('sharepoint', 'local_folder'))`,
  'ALTER TABLE documents ADD COLUMN content_text TEXT, ADD COLUMN content_hash TEXT',
  `CREATE UNIQUE INDEX idx_dsc_local_folder
     ON data_source_configurations (tenant_id, site_url) WHERE type = 'local_folder'`,
];

/**
 * Reverts cleanly. Rows that depend on the 'local_folder' type (its source row, documents, runs, and
 * anything referencing those documents) are derived data and are removed so the old CHECK can be restored.
 */
export const downStatements: string[] = [
  `DELETE FROM query_citations WHERE document_id IN
     (SELECT id FROM documents WHERE source_id IN ${LOCAL_SOURCES})`,
  `DELETE FROM documents WHERE source_id IN ${LOCAL_SOURCES}`,
  `DELETE FROM ingestion_runs WHERE source_id IN ${LOCAL_SOURCES}`,
  `DELETE FROM data_source_configurations WHERE type = 'local_folder'`,
  'DROP INDEX IF EXISTS idx_dsc_local_folder',
  'ALTER TABLE documents DROP COLUMN IF EXISTS content_hash, DROP COLUMN IF EXISTS content_text',
  dropTypeCheck,
  `ALTER TABLE data_source_configurations
     ADD CONSTRAINT data_source_configurations_type_check CHECK (type = 'sharepoint')`,
];

export class LocalFolderIngestion1766000000000 implements MigrationInterface {
  name = 'LocalFolderIngestion1766000000000';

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
