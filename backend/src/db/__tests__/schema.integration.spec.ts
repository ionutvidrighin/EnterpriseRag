import { Client } from 'pg';
import { closeDatabase, initDatabase } from '..';

// Runs only when TEST_DATABASE_URL points at a pgvector-enabled PostgreSQL
// (a dedicated test database; never point this at dev data).
const url = process.env.TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;

const vec = (v: number): string =>
  `[${Array.from({ length: 1024 }, (_, i) => (i === 0 ? v : 0)).join(',')}]`;

suite('schema (live database)', () => {
  let client: Client;

  beforeAll(async () => {
    const ds = await initDatabase({ databaseUrl: url });
    await closeDatabase(ds);
    client = new Client({ connectionString: url });
    await client.connect();
  });

  afterAll(async () => {
    await client?.end();
  });

  it('has the extension, tables, version table and vector column', async () => {
    const ext = await client.query("SELECT 1 FROM pg_extension WHERE extname = 'vector'");
    expect(ext.rowCount).toBe(1);
    const t = await client.query(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name = ANY($1)`,
      [
        [
          'users',
          'data_source_configurations',
          'documents',
          'document_chunks',
          'embeddings',
          'ingestion_runs',
          'queries',
          'query_citations',
        ],
      ],
    );
    expect(t.rowCount).toBe(8);
    const m = await client.query('SELECT name FROM migrations');
    expect(m.rows.map((r) => r.name)).toContain('InitialSchema1765900000000');
    const col = await client.query(
      `SELECT udt_name FROM information_schema.columns WHERE table_name = 'embeddings' AND column_name = 'embedding'`,
    );
    expect(col.rows[0].udt_name).toBe('vector');
  });

  it('inserts, joins, enforces FKs, searches by vector and uses indexes', async () => {
    const src = await client.query(
      `INSERT INTO data_source_configurations (type, display_name, tenant_id, site_url, libraries)
       VALUES ('sharepoint', 'it', 't', 'https://x', '[]') RETURNING id`,
    );
    const sourceId = src.rows[0].id as string;
    try {
      const doc = await client.query(
        `INSERT INTO documents (source_id, source_document_id, title, path, file_type, last_modified_at_source, last_ingested_at)
         VALUES ($1, 'd1', 'T', '/p', 'pdf', NOW(), NOW()) RETURNING id`,
        [sourceId],
      );
      const docId = doc.rows[0].id as string;
      const chunks = await client.query(
        `INSERT INTO document_chunks (document_id, chunk_index, content) VALUES ($1, 0, 'a'), ($1, 1, 'b') RETURNING id`,
        [docId],
      );
      await client.query(
        `INSERT INTO embeddings (chunk_id, embedding, model_name, dimension) VALUES ($1, $2, 'bge-m3', 1024)`,
        [chunks.rows[0].id, vec(1)],
      );
      const joined = await client.query(
        `SELECT d.id FROM documents d JOIN document_chunks c ON c.document_id = d.id JOIN embeddings e ON e.chunk_id = c.id WHERE d.id = $1`,
        [docId],
      );
      expect(joined.rowCount).toBe(1);

      await expect(
        client.query(
          `INSERT INTO document_chunks (document_id, chunk_index, content) VALUES (gen_random_uuid(), 0, 'x')`,
        ),
      ).rejects.toThrow(/foreign key/);

      const knn = await client.query(
        `SELECT chunk_id FROM embeddings ORDER BY embedding <=> $1 LIMIT 1`,
        [vec(1)],
      );
      expect(knn.rowCount).toBe(1);

      await client.query('SET enable_seqscan = off');
      for (const sql of [
        `EXPLAIN SELECT * FROM documents WHERE source_id = '${sourceId}' AND source_document_id = 'd1'`,
        `EXPLAIN SELECT * FROM documents WHERE last_modified_at_source > NOW() - interval '1 day'`,
      ]) {
        const plan = (await client.query(sql)).rows.map((r) => r['QUERY PLAN']).join('\n');
        expect(plan).toMatch(/Index/);
      }
      await client.query('RESET enable_seqscan');
    } finally {
      await client.query('DELETE FROM documents WHERE source_id = $1', [sourceId]);
      await client.query('DELETE FROM data_source_configurations WHERE id = $1', [sourceId]);
    }
  });
});
