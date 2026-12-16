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

Copy `backend/.env.example` to `backend/.env` (git-ignored); the `dev`, `start` and `migration:*` scripts load it via Node `--env-file-if-exists`. Exported shell variables also work.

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
