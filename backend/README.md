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

## Environment variables

- `PORT` (default `8080`)
- `NODE_ENV` (default `development`)

## Logging

Not implemented yet (deferred by decision). Startup writes a single line to stdout.

## Run

- Dev server: `npm run dev:backend` (from the repo root)
- Tests: `npm run test -w @enterprise-rag/backend`
- Lint: `npm run lint -w @enterprise-rag/backend`
