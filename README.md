# Enterprise RAG

Monorepo for the Enterprise RAG platform (npm workspaces).

## Prerequisites

- Node.js 24 (LTS), 24.15 or newer (`.nvmrc` pins 24)
- npm (bundled with Node.js)

## Setup

```bash
npm install        # or `npm ci` for a clean, lockfile-exact install
npm run lint
npm run test
npm run build
```

No other manual steps or configuration are required.

## Root scripts

| Script                 | What it does                                                            |
| ---------------------- | ----------------------------------------------------------------------- |
| `npm run lint`         | ESLint (zero warnings allowed) in `shared`, `backend`, `frontend`       |
| `npm run test`         | Builds `shared`, then runs Jest (shared, backend) and Vitest (frontend) |
| `npm run build`        | Builds `shared`, `backend`, `frontend` (in that order)                  |
| `npm run format`       | Prettier write                                                          |
| `npm run dev:backend`  | Builds `shared`, starts the backend dev server (port 8080)              |
| `npm run dev:frontend` | Builds `shared`, starts the Vite dev server (port 5173)                 |

Per-package commands: `npm run <lint|test|build|dev> -w @enterprise-rag/<shared|backend|frontend>`.

## Running the dev servers

In two terminals:

```bash
npm run dev:backend    # http://localhost:8080/api/health
npm run dev:frontend   # http://localhost:5173 (proxies /api to http://localhost:8080)
```

The backend reads `PORT` (default 8080) and `NODE_ENV`.

If you change code in `shared/`, rebuild it (`npm run build -w @enterprise-rag/shared`) so `backend` and `frontend` see the new types.

## Repository layout

- `shared/` - shared types and utilities (`@enterprise-rag/shared`, built to `dist/`)
- `backend/` - Node.js + TypeScript + Express API (see [backend/README.md](backend/README.md); requires PostgreSQL with pgvector, setup in its Database section)
- `frontend/` - React + TypeScript (Vite) app
- `infra/` - deployment assets (populated in a later story)
- `docs/` - PRD, architecture and project documentation

## CI

`.github/workflows/ci.yml` runs lint, test and build for `shared`, `backend` and `frontend` on pushes and pull requests to `main`.
