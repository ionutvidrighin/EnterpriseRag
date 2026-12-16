# documents

Local demo source folder for Epic 2 (document ingestion). The backend lists the supported files below this folder via `GET /api/admin/source-files`.

- Folder location: `DOCUMENTS_DIR` (backend, default `<repo root>/documents`); in Docker it is mounted read-only at `/data/documents` from `DOCUMENTS_DIR_HOST` (default `../documents` relative to `infra/`).
- Supported extensions: `.pdf`, `.docx`, `.txt`, `.md` (case-insensitive). Hidden files and folders (names starting with `.`) are ignored.
- The sample files here are demo content and can be deleted or replaced.
- Do not commit real or confidential documents.
