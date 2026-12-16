# Backend

Express 4 + TypeScript modular monolith. Shared types come from `@enterprise-rag/shared` (consumed from its built `dist/`, so rebuild shared after changing it: `npm run build -w @enterprise-rag/shared`).

## Layout

```
src/
  app.ts            createApp(deps?) wires config, modules, routes, error handler
  main.ts           starts the HTTP server
  config/           AppConfig + loadConfig (PORT, NODE_ENV); the only place env vars are read
  routes/           createRoutes(modules): mounts module routers and serves GET /api/health
  middleware/       error handler
  modules/
    module.ts       ModuleContext, AppModule, ModuleFactory
    index.ts        moduleFactories registry + createModules(ctx)
    ingestion/      index.ts (entry), ingestion-service/controller/routes.ts
    chat/           index.ts (entry), chat-service/controller/routes.ts (retrieval & generation)
```

## Module contract

A module is built by a factory `(ctx: { config }) => { name, router, getHealth() }`. All modules receive the same shared `AppConfig`; they must not read `process.env` themselves and must not import each other.

## Add a route to an existing module

Add the handler to the module's controller (logic in the service) and register it in `<module>-routes.ts`. Paths are relative to `/api`.

## Add a new module

1. Create `src/modules/<name>/` with `index.ts` exporting `create<Name>Module: ModuleFactory`, plus service, controller and routes files.
2. Add the factory to `moduleFactories` in `src/modules/index.ts`.

No other module or router needs to change.

## Health

`GET /api/health` returns `200` with `{ "status": "ok" | "degraded", "modules": { "<name>": { "status": ... } } }`. Overall status is `ok` only if every module is `ok`. Module health is static for now (no external dependencies yet). There are no per-module health routes.

`POST /api/chat` accepts `{ "query": "<non-empty string, max 2000 chars>" }` (`Content-Type: application/json`) and returns `200` with `{ answer, citations[], meta: { latencyMs, resultStatus } }`. The response is a fixed placeholder for now (no retrieval or LLM, no auth, no database access). Errors use `{ "error": { "code", "message", "details?" } }`: `400 INVALID_REQUEST` (missing/empty/too long `query`, malformed JSON), `415 UNSUPPORTED_MEDIA_TYPE`, `500 INTERNAL_ERROR`.

```bash
curl -X POST http://localhost:8080/api/chat -H "Content-Type: application/json" -d '{"query":"What is the leave policy?"}'
```

## Environment variables

- `PORT` (default `8080`)
- `NODE_ENV` (default `development`)
- `DATABASE_URL` (required to start the server; PostgreSQL DSN, e.g. `postgres://enterprise_rag:<password>@localhost:5433/enterprise_rag`)
- `INGESTION_MAX_FILE_MB` (default `50`; largest single document that is extracted, blank/invalid/<=0 falls back to 50)
- `CHUNK_SIZE_CHARS` (default `1500`, clamped to 200..6000) and `CHUNK_OVERLAP_CHARS` (default `200`, 0..size/2); see Chunking below

Copy `backend/.env.example` to `backend/.env` (git-ignored); the `dev`, `start` and `migration:*` scripts load it via Node `--env-file-if-exists`. Exported shell variables also work.

## Document source (local folder)

Discovery of ingestable documents (Story 2.1). The `DocumentSource` interface (`modules/ingestion/sources/`) has a `LocalFolderSource` implementation; a SharePoint adapter is a deferred implementation of the same interface.

- `DOCUMENTS_DIR`: folder to list (default `<repo root>/documents`; relative values resolve against the working directory). In Docker it is `/data/documents`.
- Supported extensions (case-insensitive): `pdf`, `docx`, `txt`, `md`. Hidden entries, unsupported extensions and symlinks leaving the folder are skipped and reported in `skipped`.
- No authentication yet (Epic 5).

```bash
curl http://localhost:8080/api/admin/source-files
```

```json
{
  "source": {
    "id": "local-documents",
    "type": "local-folder",
    "displayName": "Local documents folder"
  },
  "files": [
    {
      "id": "it/sample-it-handbook.txt",
      "name": "sample-it-handbook.txt",
      "relativePath": "it/sample-it-handbook.txt",
      "size": 112,
      "modifiedAt": "2026-12-16T10:00:00.000Z",
      "extension": "txt"
    }
  ],
  "skipped": []
}
```

Errors (architecture error shape): `404 SOURCE_NOT_FOUND` (folder missing), `503 SOURCE_UNAVAILABLE` (not a readable directory).

## Fetching documents and extracting text

`POST /api/admin/ingestion-runs` reads every file listed by the document source (see above) through `DocumentSource.readFile` and extracts normalised plain text. It runs synchronously and sequentially; one failing file never stops the run. Nothing is logged. Each extracted file is stored in PostgreSQL: it is upserted into `documents` (`content_text`, `content_hash` = sha256 of the normalised text, `is_active`) under one `data_source_configurations` row of type `local_folder`, and every run is recorded in `ingestion_runs` (status `running` at start, then `succeeded`/`partial`/`failed` with counts and a per-file `log` JSONB). Per-file status is `created`, `updated` or `unchanged` (unchanged text is not rewritten); files that left the folder are marked `is_active = false`, never deleted. A database failure for one file is reported as `PERSISTENCE_FAILED` for that file only. The response carries the persisted run `id`. Migrations (including the additive `LocalFolderIngestion1766000000000`) run at backend startup. Without a database (unit tests) the service works in memory and reports status `extracted`.

Supported types and libraries: PDF (`pdf-parse`), DOCX (`mammoth`, raw text), TXT and MD (UTF-8, or UTF-16LE with a BOM; Markdown is kept as-is). Normalisation: UTF-8, BOM removed, LF line endings, control characters removed (except newline and tab), trailing whitespace trimmed, 3+ newlines collapsed to 2.

Request body (optional): `{ "mode": "full", "includeText": false }`. Only `mode: "full"` is supported (else `400 VALIDATION_ERROR`). Each extracted item has `charCount` and a 200-character `preview`; the full `text` is returned only with `includeText: true` (the endpoint is unauthenticated until Epic 5, keep it off public networks).

```bash
curl -X POST http://localhost:8080/api/admin/ingestion-runs -H 'Content-Type: application/json' -d '{"includeText":false}'
```

Response (abridged): `{ id, source, mode, status, startedAt, completedAt, totalDocuments, processedDocuments, errorCount, items: [{ id, relativePath, extension, status, charCount, preview } | { id, relativePath, extension, status: "failed", failureReason, message }], skipped }`. `status` is `succeeded` (no failures, or an empty folder), `partial` (some failed) or `failed` (all failed). Unsupported files are not extracted; they appear in `skipped`.

| failureReason       | Meaning                                                          |
| ------------------- | ---------------------------------------------------------------- |
| `CORRUPT`           | Not a valid PDF/DOCX, or damaged                                 |
| `ENCRYPTED`         | Password-protected / encrypted (passwords are not supported)     |
| `EMPTY_TEXT`        | No extractable text (blank file, scanned/image-only PDF; no OCR) |
| `FILE_TOO_LARGE`    | Larger than `INGESTION_MAX_FILE_MB`; the file is not read        |
| `UNREADABLE`        | The file could not be read (permissions, removed during the run) |
| `EXTRACTION_FAILED` | Any other parser failure                                         |

Known limitations: no OCR; no table, layout or header/footer fidelity; PDFs print page text only; no per-file timeout (a pathological PDF can hold the request open); no chunking or embeddings yet (stories 2.3/2.4); SharePoint is a later `DocumentSource` adapter. Tests use `node --experimental-vm-modules` (the `test` script sets it) because pdf.js loads its worker with a dynamic `import()`.

## Chunking

Story 2.3. After a document is extracted and persisted, `POST /api/admin/ingestion-runs` splits its normalised text into chunks and stores them in `document_chunks` (no new endpoint). The chunker (`src/modules/ingestion/chunking/chunker.ts`) is a pure, deterministic function.

- Units: paragraphs (blank-line separated); a paragraph longer than the size falls back to sentences, then words, then hard cuts (only for a single "word" longer than the size, e.g. a long URL; surrogate pairs are never split).
- Chunks are greedy runs of whole units, exact slices of `documents.content_text` (`content = content_text[char_start:char_end]`), at most `CHUNK_SIZE_CHARS` long. A heading never ends a chunk when text follows it.
- Overlap: the next chunk starts at the first unit boundary at or after `previous end - CHUNK_OVERLAP_CHARS`, so the shared text is at most the overlap (often less, or 0 when a unit is larger than the overlap).
- `section_hint`: nearest preceding heading (Markdown `#` lines, or a conservative plain-text heuristic: short single line, ALL CAPS, numbered, or Title Case); `null` before the first heading; max 200 characters. It can be wrong or null for PDF/DOCX/TXT. Page numbers are not available (the stored text no longer has page markers).
- Configuration: `CHUNK_SIZE_CHARS` (default 1500, clamped to 200..6000) and `CHUNK_OVERLAP_CHARS` (default 200, must be 0..size/2, else the default or size/2). Blank or invalid values fall back to the defaults.
- `token_count = ceil(characters / 4)`: an approximation, not the BGE-M3 tokenizer. The 6000-character ceiling keeps a chunk under BGE-M3's 8192-token window even at 1 token per character.
- Re-chunking: a document is re-chunked only when its `content_hash` or the chunking fingerprint (`v1:<size>:<overlap>`) changed (`documents.chunked_hash`). Replacement (delete + insert + hash update) is one transaction per document. Chunks of deactivated documents are kept; retrieval must filter on `documents.is_active`.
- A chunking failure fails only that file (`CHUNKING_FAILED`); the document row stays stored. Run responses and `ingestion_runs.log` carry `chunkCount` per item plus `totalChunks`, `chunkedDocuments` and the chunking configuration.
- Next: Story 2.4 embeds chunks that have no embedding row (embeddings cascade-delete with their chunk); 2.5 formalises incremental re-indexing. Known risk: `query_citations.chunk_id` has no cascade, so re-chunking a document whose chunks were already cited will fail once Epic 3 records citations.

## Embeddings

After chunking, each document's chunks that have no embedding for the configured model are embedded with BGE-M3 through Ollama (`POST {OLLAMA_BASE_URL}/api/embed`, batched) and stored in `embeddings` (`chunk_id` unique, `embedding vector(1024)`, `model_name` = the configured tag, `dimension` = 1024). No migration: the table and its HNSW cosine index come from the initial schema.

| Variable                | Default                  | Notes                                                                                                     |
| ----------------------- | ------------------------ | --------------------------------------------------------------------------------------------------------- |
| `OLLAMA_BASE_URL`       | `http://localhost:11434` |                                                                                                           |
| `EMBEDDING_MODEL`       | `bge-m3`                 | stored as `model_name`                                                                                    |
| `EMBEDDING_PROVIDER`    | `ollama`                 | `fake` = deterministic, NOT semantic (rows labelled `model_name = 'fake-sha256-1024'`); never the default |
| `EMBEDDING_BATCH_SIZE`  | 16                       | clamped 1..64                                                                                             |
| `EMBEDDING_TIMEOUT_MS`  | 120000                   | clamped 1000..600000                                                                                      |
| `EMBEDDING_MAX_RETRIES` | 2                        | clamped 0..5; transient errors only (backoff 500 ms, 1500 ms)                                             |

Behaviour: batches are saved one by one; a failing batch marks its document `embeddingStatus: 'failed'` (`EMBEDDING_FAILED`) but extraction and chunking results stay and other documents continue. Ollama unreachable, model not pulled or a wrong vector size are systemic: embedding stops for the rest of the run (later documents are `not_attempted`, `embedding.status` is `unavailable` with `errorCode`) and the run is `partial`. Re-running embeds only the missing chunks (zero model calls when everything is embedded). Run response and `ingestion_runs.log` carry `embeddedChunks`, `skippedChunks`, `failedChunks` and `embedding { status, provider, model, dimension, errorCode? }`, never chunk text. Changing `EMBEDDING_MODEL` overwrites existing rows (one embedding per chunk). Fake rows can be removed with `DELETE FROM embeddings WHERE model_name = 'fake-sha256-1024'`.

Similarity query (psql; use `<=>` so the cosine HNSW index applies):

```sql
SELECT d.path, c.chunk_index,
       1 - (e.embedding <=> (SELECT embedding FROM embeddings WHERE chunk_id = '<id>')) AS cosine
FROM embeddings e
JOIN document_chunks c ON c.id = e.chunk_id
JOIN documents d ON d.id = c.document_id
ORDER BY e.embedding <=> (SELECT embedding FROM embeddings WHERE chunk_id = '<id>')
LIMIT 5;
```

## Logging

Not implemented yet (deferred by decision). Startup writes a single line to stdout.

## Run

- Dev server: `npm run dev:backend` (from the repo root; needs a reachable database, see below)
- Tests: `npm run test -w @enterprise-rag/backend`
- Lint: `npm run lint -w @enterprise-rag/backend`

## Database (PostgreSQL 18.x + pgvector)

Schema is managed by TypeORM migrations (hand-written SQL, `pg` driver) in `src/db/migrations/`. TypeORM's `migrations` table is the version table. `createApp()` is DB-free; only `main.ts` connects and runs pending migrations at startup (it exits non-zero with a clear message if `DATABASE_URL` is unset or migrations fail).

1. Start a local pgvector PostgreSQL (host port 5433 avoids clashing with a locally installed PostgreSQL on 5432; the full Docker stack in `infra/` (see `infra/README.md`) is an alternative but does not publish Postgres to the host):

   ```
   docker run --name enterprise-rag-db -e POSTGRES_USER=enterprise_rag -e POSTGRES_PASSWORD=<local-password> -e POSTGRES_DB=enterprise_rag -p 5433:5432 -v enterprise_rag_pgdata:/var/lib/postgresql/data -d pgvector/pgvector:pg18
   ```

   Without Docker: install pgvector into a PostgreSQL 18.x on the host (see the pgvector README for Windows builds) and point `DATABASE_URL` at it.

2. Create `backend/.env` from `.env.example` with that DSN.
3. Apply migrations: `npm run migration:run -w @enterprise-rag/backend` (a second run is a no-op). Revert the last one: `npm run migration:revert -w @enterprise-rag/backend`. Starting the backend also applies pending migrations.
4. Verify in `psql`: `\dx` (shows `vector`), `\dt` (eight tables), `SELECT name FROM migrations;`.
5. Integration test (skipped unless set; use a dedicated empty test database, never dev data): `TEST_DATABASE_URL=postgres://enterprise_rag:<local-password>@localhost:5433/enterprise_rag_test npm run test -w @enterprise-rag/backend`. Create that database first: `CREATE DATABASE enterprise_rag_test;`.

Add a migration: create `src/db/migrations/<timestamp>-<name>.ts` implementing `MigrationInterface`, then append it to `src/db/migrations/index.ts`. Never edit an applied migration.

Notes: the connecting role owns the created tables (the application role). `CREATE EXTENSION vector` needs a superuser (the Docker image's `POSTGRES_USER` is one); otherwise a DBA runs `CREATE EXTENSION vector;` once. The vector index is HNSW with cosine ops on `vector(1024)` (BGE-M3); retrieval queries must use `<=>` to use it.
