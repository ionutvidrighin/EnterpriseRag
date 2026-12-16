# infra

Docker Compose stack: `postgres` (pgvector, PostgreSQL 18), `backend`, `frontend` (nginx serving the React build and proxying `/api`), and `ollama` (no models pulled by default).

## Prerequisites

Docker Engine with the Compose v2 plugin (`docker compose`). Network access to Docker Hub and npm for the first build.

## Configure

From `infra/`, copy the three example files and edit them (the real files are git-ignored; never commit them):

```bash
cd infra
cp env/.env.postgres.example env/.env.postgres
cp env/.env.backend.example env/.env.backend
cp env/.env.frontend.example env/.env.frontend
```

Set the same password in `POSTGRES_PASSWORD` (`.env.postgres`) and in `DATABASE_URL` (`.env.backend`; URL-encode special characters).

| Variable                                            | File            | Purpose                                                       |
| --------------------------------------------------- | --------------- | ------------------------------------------------------------- |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | `.env.postgres` | Database credentials/name (applied on first volume init only) |
| `PORT`, `NODE_ENV`, `DATABASE_URL`                  | `.env.backend`  | Backend config; DB host is the service name `postgres`        |
| `OLLAMA_BASE_URL`                                   | `.env.backend`  | Placeholder for later epics (unused today)                    |
| `BACKEND_HOST`, `BACKEND_PORT`                      | `.env.frontend` | Where nginx proxies `/api`                                    |
| `FRONTEND_PORT`, `BACKEND_TAG`, `FRONTEND_TAG`      | `.env.frontend` | Read by Compose itself: pass the file with `--env-file`       |

Note: `POSTGRES_*` only take effect when the data volume is first created. To change credentials on an existing volume, either change the role password inside Postgres or reset the volume (`down -v`, destroys data).

## Start / stop

```bash
docker compose --env-file env/.env.frontend up -d --build   # start (build images)
docker compose --env-file env/.env.frontend ps              # status / health
docker compose --env-file env/.env.frontend logs -f backend # logs
docker compose --env-file env/.env.frontend down            # stop, keep data
docker compose --env-file env/.env.frontend down -v         # stop and DELETE data volumes
```

Root shortcuts: `npm run stack:up`, `npm run stack:down`, `npm run stack:logs`.

## Endpoints

Base URL: `http://localhost:8081` (or your `FRONTEND_PORT`).

```bash
curl http://localhost:8081/api/health
curl -X POST http://localhost:8081/api/chat -H "Content-Type: application/json" -d '{"query":"What is the policy?"}'
```

## Documents mount

The backend lists documents from a local folder (see `documents/README.md`). Compose mounts the repo-root `documents/` folder read-only at `/data/documents` (`DOCUMENTS_DIR` is fixed there by `docker-compose.yml`). Point it elsewhere with the Compose variable `DOCUMENTS_DIR_HOST` (shell or `infra/.env`; default `../documents`, relative to `infra/`). The backend runs as `USER node`, so the host files must be world-readable; on Docker Desktop the host path must be in a shared drive. Files are read per request: add or remove files without a rebuild or restart.

```bash
curl http://localhost:8081/api/admin/source-files
```

## Exposure

| Service    | Host port                | Notes                                                          |
| ---------- | ------------------------ | -------------------------------------------------------------- |
| `frontend` | `${FRONTEND_PORT:-8081}` | Only published port                                            |
| `backend`  | none                     | Reachable via nginx `/api` only                                |
| `postgres` | none                     | Inspect: `docker compose exec postgres psql -U <user> -d <db>` |
| `ollama`   | none                     | Internal `http://ollama:11434`                                 |

The Postgres data volume is mounted at `/var/lib/postgresql` (PostgreSQL 18 image layout).

## Ollama models (optional)

Nothing is pulled by default. Models are multi-GB: `docker compose exec ollama ollama pull <model>`. GPU passthrough is a commented block in `docker-compose.yml` (needs the NVIDIA runtime).

## Embeddings (Story 2.4)

Ingestion embeds every chunk with BGE-M3 through Ollama. The model is not pulled by default (about 1.2 GB). For a backend running on the host (npm), publish Ollama on the loopback interface with the opt-in override (not part of the default stack):

```
cd infra
docker compose -f docker-compose.yml -f docker-compose.ollama-host.yml up -d ollama
docker compose exec ollama ollama pull bge-m3
curl http://127.0.0.1:11434/api/tags
```

Then set `OLLAMA_BASE_URL=http://127.0.0.1:11434` in `backend/.env`. Inside compose the backend uses `http://ollama:11434` and needs no override. The backend tolerates Ollama being absent: extraction and chunking still succeed and the run reports the embedding failure.

## Image tags and rollback

Backend and frontend images are built locally and tagged `enterprise-rag-backend:${BACKEND_TAG}` / `enterprise-rag-frontend:${FRONTEND_TAG}` (default `0.1.0`). To release a new version, set a new tag in `.env.frontend` and `up -d --build`. To roll back, set the tag back to a previously built known-good tag and run `up -d` (without `--build` to reuse the existing image); then re-check health and chat.

## Reset

`docker compose --env-file env/.env.frontend down -v` removes containers, network and this project's volumes (`postgres_data`, `ollama_data`).
