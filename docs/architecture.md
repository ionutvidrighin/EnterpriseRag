## Introduction*

This Architecture Document describes the overall system design for **EnterpriseRAG**, a self-hosted, Retrieval Augmented Generation (RAG) platform that connects to enterprise knowledge sources (initially SharePoint) to provide secure, source-grounded answers to employee questions.

EnterpriseRAG is intended to reduce time spent searching for information, improve confidence in answers, and establish a central, trusted interface for accessing organizational knowledge across departments. The architecture focuses on how backend services, data stores, AI models, and supporting infrastructure work together, while also outlining the high-level shape of the React-based chat UI and admin console.

This document serves as the guiding technical blueprint for the platform. It captures key architectural decisions, system boundaries, data flows, and non-functional considerations (performance, security, observability, and on-prem deployment constraints). It is the primary reference for engineers, architects, and operators when designing, implementing, and evolving EnterpriseRAG.

**Relationship to frontend architecture:**
- The React-based chat UI and admin console are treated here as clients of the backend APIs, with a focus on how they interact with the ingestion and retrieval/generation services.
- If a dedicated Frontend Architecture Document is created later, it should be read alongside this document. Core technology choices and cross-cutting concerns defined here (e.g., Node.js services, PostgreSQL/pgvector, authentication, logging, and deployment model) are authoritative and apply to both frontend and backend components.

The remainder of this document details the high level architecture, technology stack, data models, components, workflows, and operational considerations required to deliver EnterpriseRAG as a secure, on-prem, containerized AI workspace.

## High Level Architecture*

### Technical Summary

EnterpriseRAG is implemented as a containerized, on-premises web application consisting of a React frontend, a single Node.js backend service with clearly separated modules, a PostgreSQL database with pgvector for document embeddings and metadata, and an external model runtime (e.g., Ollama) for embeddings and answer generation. The system is deployed within the customers infrastructure using Docker or Docker Compose.

Key responsibilities are organized into backend modules rather than separate services for MVP:
- **Ingestion module**: Connects to SharePoint, fetches and parses documents, chunks content, generates embeddings via the model runtime, and writes documents, chunks, and embeddings into PostgreSQL/pgvector.
- **Retrieval & generation module**: Handles chat queries, generates query embeddings, performs vector similarity search, constructs augmented prompts, calls the model runtime, and returns grounded answers with citations.
- **Admin & configuration module**: Exposes APIs for configuring SharePoint sources, triggering ingestion, and viewing ingestion/index status.
- **Auth & access control module**: Integrates with Microsoft Entra ID for user authentication and aligns retrieval results with SharePoint-based permissions.

The React frontend provides two primary experiences: a chat workspace for knowledge workers and an admin console for configuring sources and monitoring ingestion. Both interact with the same backend service over HTTPS.

### High Level Overview

At a high level, EnterpriseRAG operates as follows:
- Users authenticate via Microsoft Entra ID and access the web UI.
- Admin users configure which SharePoint sites/libraries are in scope and trigger ingestion jobs.
- The ingestion module periodically connects to SharePoint, ingests documents, extracts text, chunks them, and stores embeddings in PostgreSQL/pgvector.
- When a user asks a question, the retrieval & generation module generates a query embedding, performs vector search over stored embeddings, constructs a prompt with the most relevant chunks, and calls the model runtime (e.g., Ollama) to generate an answer.
- The backend returns the answer plus citations to the frontend, which displays them in the chat UI with links/snippets back to the originating documents.

### High Level Project Diagram

```mermaid
flowchart LR
  U["Enterprise user"] --> BFF["React web app (chat UI and admin console)"]
  ADMIN["Admin user"] --> BFF

  subgraph BE["Node.js backend service (modular)"]
    INGEST["Ingestion module (SharePoint, chunking, embeddings)"]
    RETRIEVE["Retrieval & generation module"]
    ADMINAPI["Admin & configuration module"]
    AUTHZ["Auth & access control module (Entra ID, SharePoint-aligned)"]
  end

  BFF -->|"HTTPS (REST/WebSocket)"| BE

  subgraph SP["SharePoint Online or on-prem equivalent"]
    SPO["SharePoint document libraries"]
  end

  subgraph DB["PostgreSQL with pgvector"]
    METADATA["Documents and chunks"]
    VEC["Embeddings (pgvector)"]
  end

  subgraph MR["Model runtime (e.g., Ollama)"]
    EMB["Embedding model"]
    LLM["Generation model"]
  end

  INGEST -->|"Fetch documents"| SPO
  INGEST -->|"Store documents, chunks"| METADATA
  INGEST -->|"Store embeddings"| VEC
  INGEST -->|"Embedding calls"| EMB

  RETRIEVE -->|"Query embeddings"| EMB
  RETRIEVE -->|"Vector search"| VEC
  RETRIEVE -->|"Read metadata"| METADATA
  RETRIEVE -->|"Answer generation"| LLM

  BE -->|"User auth (OIDC/SAML via Entra ID)"| AUTH["Entra ID"]

  AUTHZ --> SPO
```

### Architectural and Design Patterns

The architecture follows a **modular monolith** pattern for the backend in the MVP, with explicit module boundaries for ingestion, retrieval/generation, admin/configuration, and auth/access control. This provides:
- **Operational simplicity** for on-prem deployments (single backend container) while
- **Clear separation of concerns** that allows future extraction into independent services if scale or organizational needs demand it.

Key patterns include:
- **Hexagonal / ports-and-adapters** style boundaries for external integrations (SharePoint, model runtime, database), so interfaces to these systems are isolated behind well-defined adapters.
- **CQRS-style separation** between ingestion (write-heavy, batch-oriented) and retrieval (read-heavy, latency-sensitive) code paths within the same service.
- **RAG pipeline orchestration** encapsulated behind a retrieval service API that the chat endpoint calls, keeping UI concerns decoupled from retrieval and prompt construction logic.

This high-level structure is designed to support the MVP goals while providing a clear path to scale out (e.g., separate ingestion worker processes, dedicated retrieval service instances, or a separate model-serving tier) as usage grows.


## Tech Stack*

This section defines the **authoritative technology choices** for EnterpriseRAG. All subsequent design, implementation, and documentation must align with these selections. Any future changes to the stack should be reflected here first and then propagated to other sections.

### Technology Stack Table

| Category                     | Choice                                      | Version / Notes                                                                 |
|-----------------------------|---------------------------------------------|---------------------------------------------------------------------------------|
| Frontend language           | TypeScript                                  | Suggested: 5.6.x (LTS-aligned)                                                  |
| Frontend framework          | React                                       | Suggested: 18.3.x                                                               |
| Frontend build tooling      | Vite                                        | Preferred for faster dev/build; React + TS template                             |
| UI component library        | To be confirmed (e.g., MUI or Chakra)       | Enterprise-friendly, accessible component set                                   |
| State management            | React Query + local React state             | Server data via React Query; minimal global state                               |
| Backend language/runtime    | Node.js                                     | Suggested: 20.x LTS                                                             |
| Backend framework           | Express or Fastify                          | Lightweight HTTP framework; final choice can be made at implementation time     |
| Auth integration            | Microsoft Entra ID (OIDC)                   | For SSO and mapping to SharePoint permissions                                   |
| Primary database            | PostgreSQL                                  | Suggested: 16.x; single DB for operational data                                 |
| Vector extension            | pgvector                                    | Similarity search over embeddings                                               |
| ORM / DB access             | Prisma or TypeORM                           | Type-safe data access; final choice to be aligned with team preference          |
| Model runtime               | Ollama                                      | Local model runtime for embeddings and generation                               |
| Embedding model             | BGE-M3                                      | Runs under Ollama; used for document and query embeddings                       |
| Chat / generation model     | Qwen                                        | Runs under Ollama; chosen for RAG answer quality vs latency                     |
| Containerization            | Docker                                      | Images for frontend, backend, and database                                      |
| Orchestration (MVP)         | Docker Compose                              | On-prem deployment coordination; K8s considered later                           |
| Source control              | Git                                         | Hosted per customer (e.g., GitHub, Azure DevOps)                                |
| CI                          | To be confirmed (e.g., GitHub Actions)      | Unit tests and builds on each main-branch change                                |
| Logging                     | Node.js structured logging (e.g., Pino)     | JSON logs with request IDs, levels, and service metadata                        |
| Monitoring / metrics        | To be confirmed (Prometheus-compatible)     | Basic service and usage metrics integration                                     |
| Document source             | SharePoint                                  | Initial document integration target                                             |
| PDF parsing                 | pdf-parse                                   | For extracting text from PDF documents                                          |
| DOCX parsing                | Mammoth.js                                  | For extracting text from Word documents                                         |

Open items where a specific product must still be chosen (UI library, ORM, CI system, monitoring stack) should be resolved early in implementation and the table updated accordingly.


## Data Models*

This section defines the core data entities and relationships for EnterpriseRAG. The goal is to support a single SharePoint tenant per deployment (for now), while keeping the schema extensible for future multi-tenant or multi-source scenarios. The implementation will use **PostgreSQL 16.x with pgvector** and **TypeORM** as the ORM.

### Core Entities

#### 1. Users
Represents authenticated users accessing EnterpriseRAG via Microsoft Entra ID.

- `id` (UUID, PK)
- `entra_object_id` (string, unique) – stable identifier from Entra ID
- `upn` (string) – user principal name / email
- `display_name` (string)
- `is_admin` (boolean) – flags access to admin console
- `created_at` (timestamp)
- `updated_at` (timestamp)

**Notes:**
- User records are created/updated on first sign-in (just-in-time provisioning).
- Authorization to content is aligned with SharePoint permissions (not stored directly here), but `is_admin` controls access to EnterpriseRAG admin features.

#### 2. DataSourceConfiguration
Captures configuration for the connected SharePoint environment.

- `id` (UUID, PK)
- `type` (enum: `sharepoint`)
- `display_name` (string)
- `tenant_id` (string)
- `site_url` (string)
- `libraries` (JSONB) – list of libraries / document sets in scope
- `created_by_user_id` (UUID, FK → Users)
- `created_at` (timestamp)
- `updated_at` (timestamp)

**Notes:**
- Only one active SharePoint configuration is expected per deployment for MVP.
- The JSONB `libraries` field allows flexible representation of selected sites/libraries.

#### 3. Documents
Represents a logical document ingested from SharePoint.

- `id` (UUID, PK)
- `source_id` (UUID, FK → DataSourceConfiguration)
- `source_document_id` (string) – SharePoint document ID or unique URL
- `title` (string)
- `path` (string) – e.g., library/folder path
- `file_type` (string, e.g., `pdf`, `docx`, `txt`)
- `size_bytes` (bigint, nullable)
- `last_modified_at_source` (timestamp) – from SharePoint metadata
- `last_ingested_at` (timestamp)
- `is_active` (boolean) – soft-delete / retired flag
- `created_at` (timestamp)
- `updated_at` (timestamp)

**Notes:**
- `source_document_id` is used to detect changes and support incremental re-ingestion.
- `is_active` is toggled when documents are removed or access is revoked.

#### 4. DocumentChunks
Stores text chunks derived from documents.

- `id` (UUID, PK)
- `document_id` (UUID, FK → Documents)
- `chunk_index` (integer) – order within document
- `content` (text) – normalized chunk text
- `token_count` (integer, optional)
- `section_hint` (string, nullable) – optional heading or section title
- `created_at` (timestamp)
- `updated_at` (timestamp)

**Notes:**
- Chunking parameters (size, overlap) are controlled by ingestion configuration and applied consistently.
- `section_hint` can be used to improve UI snippets or debugging.

#### 5. Embeddings
Stores vector representations of chunks for semantic retrieval.

- `id` (UUID, PK)
- `chunk_id` (UUID, FK → DocumentChunks, unique)
- `embedding` (vector) – pgvector column
- `model_name` (string) – e.g., `BGE-M3`
- `dimension` (integer)
- `created_at` (timestamp)

**Notes:**
- One embedding per chunk per model for MVP (single embedding model: BGE-M3).
- If multiple embedding models are introduced later, uniqueness will be on `(chunk_id, model_name)`.

#### 6. IngestionRuns
Represents ingestion jobs for monitoring and troubleshooting.

- `id` (UUID, PK)
- `source_id` (UUID, FK → DataSourceConfiguration)
- `started_at` (timestamp)
- `completed_at` (timestamp, nullable)
- `status` (enum: `running`, `succeeded`, `failed`, `partial`)
- `total_documents` (integer, nullable)
- `processed_documents` (integer, nullable)
- `error_count` (integer, nullable)
- `triggered_by_user_id` (UUID, FK → Users, nullable)
- `log` (text or JSONB, nullable) – summary of key errors/warnings

**Notes:**
- Used to power the admin ingestion/index status dashboard.

#### 7. Queries
Captures high-level analytics about user queries (without storing raw sensitive text where policies require).

- `id` (UUID, PK)
- `user_id` (UUID, FK → Users)
- `normalized_query_hash` (string, nullable) – hashed form of query for analytics
- `raw_query` (text, nullable, configurable) – may be disabled or truncated per policy
- `response_latency_ms` (integer)
- `result_status` (enum: `answered`, `partial`, `no_context`, `error`)
- `created_at` (timestamp)

**Notes:**
- Enables basic usage metrics and performance monitoring without requiring full text retention.

#### 8. QueryCitations
Links responses back to underlying chunks/documents for auditability and UI display.

- `id` (UUID, PK)
- `query_id` (UUID, FK → Queries)
- `document_id` (UUID, FK → Documents)
- `chunk_id` (UUID, FK → DocumentChunks)
- `rank` (integer) – rank of the chunk in retrieval
- `similarity_score` (float)

**Notes:**
- Drives the UI citation list and can be used to analyze retrieval quality.

### Relationships Overview

At a high level, the relationships between core entities are:

- One **DataSourceConfiguration** → many **Documents**
- One **Document** → many **DocumentChunks**
- One **DocumentChunk** → one **Embedding** (per model)
- One **IngestionRun** → many affected **Documents** and **DocumentChunks** (implicit via timestamps and logs)
- One **User** → many **Queries**
- One **Query** → many **QueryCitations** → many **Documents** / **DocumentChunks**

This schema is designed to:
- Support efficient semantic search using pgvector.
- Enable incremental re-ingestion by tracking `last_modified_at_source` and `source_document_id`.
- Provide enough metadata for observability, debugging, and basic analytics, while respecting privacy constraints.

Future extensions (multi-tenant, additional document sources, per-user access caching, model A/B testing) can be added by introducing new entities or expanding existing ones without breaking the core structure above.

## Components*

This section describes the major logical components of EnterpriseRAG, their responsibilities, exposed interfaces, and key dependencies. The implementation is organized as a **monorepo** with a single backend service (modular monolith) and a React frontend, plus infrastructure components (PostgreSQL/pgvector, Ollama, SharePoint).

### Component List

1. **Web Frontend (React App)**
2. **API Backend (Node.js modular service)**
   - Ingestion Module
   - Retrieval & Generation Module
   - Admin & Configuration Module
   - Auth & Access Control Module
3. **Persistence Layer (PostgreSQL + pgvector)**
4. **Model Runtime (Ollama)**
5. **External Integration: SharePoint Connector**

#### 1. Web Frontend (React App)

**Primary responsibility**
- Provide the user-facing chat workspace and admin console for configuring sources and monitoring ingestion/index status.

**Key features / sub-areas**
- Chat UI: message list, input box, loading & error states, displaying answers and citations.
- Admin UI: configure SharePoint sources, trigger ingestion runs, view ingestion/index status.
- Auth shell: handle redirects to Microsoft Entra ID and store session tokens (via backend APIs).

**Key interfaces**
- `POST /api/chat` – send user questions and receive answers + citations.
- `GET/POST /api/admin/sources` – list and update SharePoint source configuration.
- `POST /api/admin/ingestion-runs` – trigger ingestion runs.
- `GET /api/admin/ingestion-runs` – view recent ingestion runs and statuses.
- `GET /api/auth/me` – retrieve current user profile and role (admin vs standard).

**Dependencies**
- API Backend over HTTPS.
- Browser-based integration with Entra ID via redirects (through backend.

#### 2. API Backend (Node.js modular service)

The backend is a single deployable Node.js service structured into clear modules.

##### 2.1 Ingestion Module

**Primary responsibility**
- Orchestrate ingestion from SharePoint into PostgreSQL/pgvector, including fetching documents, extracting text, chunking, embedding, and persistence.

**Key interfaces (internal and external)**
- `POST /api/admin/ingestion-runs` – start ingestion run (admin-only).
- Internal job runner / scheduler (e.g., cron-like or external trigger) that executes ingestion pipelines.
- Interfaces to:
  - SharePoint Connector (for listing libraries, fetching files and metadata).
  - Model Runtime (Ollama) for embedding generation using BGE-M3.
  - Persistence layer for `Documents`, `DocumentChunks`, `Embeddings`, and `IngestionRuns`.

**Dependencies**
- SharePoint Connector.
- Model Runtime (Ollama) – embedding endpoint.
- PostgreSQL/pgvector via TypeORM.

##### 2.2 Retrieval & Generation Module

**Primary responsibility**
- Serve chat requests by performing semantic retrieval and RAG-based answer generation.

**Key interfaces**
- `POST /api/chat`
  - Validate user session and permissions.
  - Generate query embedding using BGE-M3 via Ollama.
  - Perform vector search over `Embeddings` (pgvector) and fetch associated chunks/documents.
  - Construct augmented prompt and call Qwen model via Ollama.
  - Persist query metadata (`Queries`, `QueryCitations`) and return answer + citations.

**Dependencies**
- Model Runtime (Ollama) – embedding and generation endpoints.
- PostgreSQL/pgvector via TypeORM (`DocumentChunks`, `Embeddings`, `Documents`, `Queries`, `QueryCitations`).
- Auth & Access Control Module for filtering results according to SharePoint permissions.

##### 2.3 Admin & Configuration Module

**Primary responsibility**
- Provide APIs for configuring data sources and monitoring system state.

**Key interfaces**
- `GET /api/admin/sources` – fetch current SharePoint configuration.
- `POST /api/admin/sources` – create/update configuration (single active configuration for MVP).
- `GET /api/admin/ingestion-runs` – list recent ingestion runs and high-level stats.

**Dependencies**
- Persistence layer (`DataSourceConfiguration`, `IngestionRuns`).
- Auth & Access Control Module (admin-only access).

##### 2.4 Auth & Access Control Module

**Primary responsibility**
- Integrate with Microsoft Entra ID for authentication and align access with SharePoint permissions.

**Key responsibilities**
- Handle OIDC/OAuth flows with Entra ID.
- Map Entra ID tokens/claims to local `Users` records and roles (`is_admin`).
- Provide middleware/guards for protecting admin APIs.
- Enforce document-level access by aligning retrieval with SharePoint permissions (see Security section for deeper detail).

**Key interfaces**
- `GET /api/auth/me` – return user profile and roles.
- Auth middleware for securing `/api/chat` and `/api/admin/*` endpoints.

**Dependencies**
- Entra ID (OIDC endpoints).
- SharePoint Connector (for permission-aligned access checks, where needed).
- Persistence layer (`Users`).

#### 3. Persistence Layer (PostgreSQL + pgvector)

**Primary responsibility**
- Provide durable storage for operational data (users, configurations, ingestion runs, queries) and embeddings for semantic search.

**Key aspects**
- Normalized relational schema using TypeORM entities for `Users`, `DataSourceConfiguration`, `Documents`, `DocumentChunks`, `Embeddings`, `IngestionRuns`, `Queries`, `QueryCitations`.
- pgvector extension for similarity search (kNN) on embeddings.
- Indexes on `source_document_id`, `last_modified_at_source`, and vector columns for performance.

**Interfaces**
- Accessed exclusively via the API Backend using TypeORM repositories.

#### 4. Model Runtime (Ollama)

**Primary responsibility**
- Host and serve local AI models for embeddings and text generation.

**Key aspects**
- Serves embedding model **BGE-M3** for document and query embeddings.
- Serves generation model **Qwen** for answer generation.
- Exposed as an HTTP API, reachable only from within the trusted network.

**Interfaces**
- Embeddings API – called by Ingestion and Retrieval & Generation Modules.
- Chat/completion API – called by Retrieval & Generation Module.

#### 5. External Integration: SharePoint Connector

**Primary responsibility**
- Provide a focused integration layer for interacting with SharePoint.

**Key responsibilities**
- Authenticate to SharePoint using configured credentials and Entra app registration.
- List available sites/libraries for configuration.
- Fetch document metadata and file contents for ingestion.
- Provide hooks/APIs to support incremental re-ingestion (e.g., via change tokens or timestamps).

**Interfaces**
- Internal SDK or wrapper module used by Ingestion and Auth & Access Control Modules.

### Component Diagram

```mermaid
flowchart LR
  U["User (knowledge worker)"] --> UI["React Web Frontend (chat and admin)"]
  A["Admin user"] --> UI

  subgraph BE["Node.js API Backend (modular)"]
    ING["Ingestion module"]
    RET["Retrieval & generation module"]
    ADM["Admin & configuration module"]
    AUTH["Auth & access control module"]
  end

  UI -->|"HTTPS API calls"| BE

  subgraph DB["PostgreSQL + pgvector"]
    TBL["Entities (Users, Documents, Chunks, Embeddings, Runs, Queries)"]
  end

  subgraph SP["SharePoint"]
    LIB["Sites and document libraries"]
  end

  subgraph MR["Ollama model runtime"]
    EMB["BGE-M3 embedding model"]
    LLM["Qwen generation model"]
  end

  ING -->|"List/fetch documents"| LIB
  ING -->|"Persist documents and chunks"| TBL
  ING -->|"Generate embeddings"| EMB
  RET -->|"Query embeddings"| EMB
  RET -->|"Vector search and metadata"| TBL
  RET -->|"Generate answers"| LLM

  BE -->|"SQL and vector queries"| TBL
  BE -->|"Auth (OIDC)"| IDP["Microsoft Entra ID"]
```

These components align with the monorepo and modular-monolith approach, while keeping boundaries clear enough to be split into independent services in future iterations if scale or organizational constraints require it.

## External APIs*

EnterpriseRAG integrates with several external APIs and platforms. This section describes the key external interfaces, authentication patterns, and usage expectations.

### Microsoft Entra ID (Authentication & Identity)

**Purpose**
- Provide authentication and single sign-on for EnterpriseRAG users.
- Issue tokens used to secure backend APIs and align with SharePoint permissions.

**Integration pattern**
- Protocol: OpenID Connect (OIDC) / OAuth 2.0.
- Flow: Authorization Code Flow with PKCE.
- The React frontend redirects users to Entra ID for sign-in; the backend handles token exchange and validation.

**Key endpoints / concepts**
- Authorization endpoint – used for sign-in redirects.
- Token endpoint – used by the backend to exchange auth code for access and ID tokens.
- JWKS endpoint – used by the backend to validate ID/access tokens.
- Scopes – include Microsoft Graph / SharePoint scopes required to read documents and user profile information.

**Usage in EnterpriseRAG**
- Backend validates ID tokens on each API request (e.g., `/api/chat`, `/api/admin/*`).
- User identity (`entra_object_id`, UPN, display name) is mapped to `Users` table records.
- Admin role assignment is controlled in EnterpriseRAG (e.g., via configuration or group mapping – see Security section for details).

### Microsoft Graph / SharePoint APIs (Document Source)

**Purpose**
- Discover and ingest documents from SharePoint document libraries that are in scope for EnterpriseRAG.
- Optionally align document-level access with SharePoint permissions.

**Integration pattern**
- Protocol: HTTPS REST APIs via Microsoft Graph (preferred) or SharePoint REST APIs as needed.
- Authentication: OAuth 2.0 using application registration in Entra ID (client credentials or delegated flow depending on deployment model).

**Key operations**
- List sites/libraries – used to populate admin configuration UI.
- List documents within selected libraries – with pagination support.
- Fetch document metadata – title, path, file type, size, modified timestamps.
- Download file content – for PDF/DOCX/TXT and other supported formats.

**Usage in EnterpriseRAG**
- Ingestion module uses a SharePoint Connector wrapper to:
  - Enumerate sites/libraries for admin configuration.
  - Fetch documents incrementally based on `last_modified_at_source` or change tokens.
  - Retrieve file content for parsing via `pdf-parse` and `Mammoth.js`.
- The Security section will define how permission checks are aligned with SharePoint; for MVP, the primary focus is correct ingestion and avoiding overexposure of content at retrieval time.

### Ollama (Model Runtime)

**Purpose**
- Serve local AI models for embeddings (BGE-M3) and text generation (Qwen) within the customer’s infrastructure.

**Integration pattern**
- Protocol: HTTP APIs exposed by the Ollama runtime.
- Network: Accessible only from the EnterpriseRAG backend (private network / localhost within the deployment environment).

**Key operations**
- Embeddings endpoint – generate embeddings using **BGE-M3** for:
  - Document chunks during ingestion.
  - User queries at retrieval time.
- Chat/completion endpoint – generate answers using **Qwen** based on augmented prompts.

**Usage in EnterpriseRAG**
- Ingestion module:
  - Calls embeddings endpoint with chunk text.
  - Stores returned vectors in `Embeddings` (pgvector) with `model_name = 'BGE-M3'`.
- Retrieval & generation module:
  - Calls embeddings endpoint for user questions.
  - Calls chat/completion endpoint with augmented prompt (user question + retrieved chunks).

**Operational considerations**
- Timeouts and retries should be configured conservatively to avoid UI hangs.
- Model selection (BGE-M3, Qwen) is managed via Ollama configuration and environment variables.
- Resource usage (GPU/CPU) and concurrency limits should be tuned for the expected query and ingestion loads.

### Other External Integrations (Future)

Potential future integrations (not in MVP scope but relevant for design):
- Additional document sources (e.g., file shares, other DMS systems).
- External monitoring/alerting platforms for forwarding logs and metrics.

These should follow the same integration principles: strongly typed adapters, clear boundaries, and configuration-driven endpoints and credentials.

## Core Workflows*

This section describes the primary end-to-end flows in EnterpriseRAG. The two most important workflows are:
- Document ingestion and indexing from SharePoint.
- Chat query handling using the RAG pipeline.

### Workflow 1: Document Ingestion & Indexing (SharePoint → PostgreSQL/pgvector)

High-level steps:
1. **Trigger ingestion**
   - Admin initiates an ingestion run from the admin UI ("Run ingestion" action) or via a scheduled job.
   - The backend creates an `IngestionRuns` record with status `running`.

2. **Discover scope**
   - Ingestion module reads the active `DataSourceConfiguration` for SharePoint (tenant, site, libraries).
   - Calls the SharePoint Connector (backed by Microsoft Graph / SharePoint APIs) to enumerate sites/libraries and documents in scope.

3. **Fetch documents and metadata**
   - For each document in the configured libraries:
     - Retrieve metadata (title, path, file type, size, last modified timestamp, source ID).
     - Compare `last_modified_at_source` and `source_document_id` against existing `Documents` to determine if the document is new, updated, or unchanged.

4. **Download and parse content**
   - For new/updated documents:
     - Download file content from SharePoint.
     - Parse text using:
       - `pdf-parse` for PDFs.
       - `Mammoth.js` for DOCX.
       - Plain-text handling for TXT/other simple formats.
     - Handle unsupported or corrupted files by logging errors to `IngestionRuns.log` and continuing.

5. **Chunking and metadata preparation**
   - Apply the configured chunking strategy to split document text into `DocumentChunks`:
     - Generate chunk content with size and overlap parameters.
     - Capture `chunk_index`, `section_hint` (e.g., heading), and `token_count` where available.
   - Persist/Update `Documents` and `DocumentChunks` records.

6. **Embedding generation**
   - For each new/updated chunk:
     - Call the Ollama embeddings endpoint with the chunk text and BGE-M3 model.
     - Store returned vectors in `Embeddings` (`embedding`, `model_name = 'BGE-M3'`, `dimension`).
   - Failures for individual chunks are logged but do not abort the entire run.

7. **Cleanup and completion**
   - Optionally retire or mark `is_active = false` for documents that no longer exist in SharePoint.
   - Update `IngestionRuns` with `total_documents`, `processed_documents`, `error_count`, and `status` (`succeeded`, `partial`, or `failed`).
   - Admin UI updates ingestion status and shows summary metrics.

### Workflow 2: Chat Query Handling (RAG Answer Generation)

High-level steps:
1. **User authentication and request**
   - User accesses the chat UI and signs in via Microsoft Entra ID.
   - Frontend sends a `POST /api/chat` request with the user’s question and session token.

2. **Request validation and context setup**
   - Backend validates the token (OIDC) and resolves the user in the `Users` table (creating/updating as needed).
   - Applies authorization checks (e.g., user must be active; additional checks described in the Security section).

3. **Query embedding generation**
   - Retrieval & Generation Module calls the Ollama embeddings endpoint with the user question using BGE-M3.
   - The resulting query vector is used for similarity search.

4. **Semantic retrieval**
   - Perform vector similarity search over `Embeddings` (pgvector) to retrieve top-k chunks.
   - Join results with `DocumentChunks` and `Documents` to obtain chunk text and document metadata.
   - Filter results based on access control rules aligned with SharePoint permissions (see Security section).

5. **Prompt construction**
   - Build an augmented prompt that includes:
     - Clear system instructions (e.g., answer concisely, ground responses in provided context, use citations).
     - The user’s question.
     - A selected subset of retrieved chunks (truncated as needed to honor context limits).
   - Include structured markers to later map parts of the answer back to specific chunks/documents.

6. **Answer generation**
   - Call Ollama’s chat/completion endpoint with the augmented prompt using the Qwen model.
   - Apply timeouts and fallback handling:
     - If the model times out or fails, return an appropriate error or fallback message to the user.

7. **Response assembly and persistence**
   - Parse the model response and map citations/source markers back to `Documents` and `DocumentChunks`.
   - Create a `Queries` record capturing latency, result status (`answered`, `no_context`, `error`), and optional hashed query.
   - Create `QueryCitations` records for each referenced chunk with ranking and similarity scores.

8. **Return response to frontend**
   - Return JSON payload to the frontend containing:
     - Answer text.
     - Structured list of citations (document title, snippet, link/path, and rank).
     - Any flags such as low-confidence or limited context.
   - Frontend renders the answer, citations, and error/low-confidence indicators appropriately.

These workflows provide the backbone of EnterpriseRAG behavior and are referenced by the Error Handling, Security, and Observability sections for more detailed concerns (retries, logging, permission checks, and metrics).

## REST API Spec

This section documents the primary REST APIs exposed by the EnterpriseRAG backend for the MVP. All endpoints are served under a common base path (e.g., `/api`) and secured via Microsoft Entra ID (OIDC) unless otherwise noted.

### Common Conventions

- **Base URL:** `/api`
- **Auth:** Bearer token (access token issued by Entra ID) in the `Authorization` header: `Authorization: Bearer <token>`.
- **Format:** JSON request and response bodies.
- **Error format (MVP):**
  ```json
  {
    "error": {
      "code": "string",
      "message": "Human-readable description",
      "details": "Optional additional context"
    }
  }
  ```

---

### POST /api/chat

Submits a user question and returns a RAG-generated answer with citations.

**Auth:** Required (authenticated user).

**Request body**
```json
{
  "query": "How do I submit an IT ticket?"
}
```

- `query` (string, required): The user’s natural language question.

**Successful response**
```json
{
  "answer": "You can submit an IT ticket by ...",
  "citations": [
    {
      "documentId": "uuid",
      "documentTitle": "IT Support Handbook",
      "snippet": "To submit an IT ticket, ...",
      "path": "/sites/IT/Shared Documents/IT Support Handbook.pdf",
      "rank": 1
    }
  ],
  "meta": {
    "latencyMs": 1234,
    "resultStatus": "answered"  
  }
}
```

- `answer` (string): Model-generated answer text.
- `citations` (array): References to underlying documents/chunks.
- `meta.latencyMs` (number): End-to-end request latency.
- `meta.resultStatus` (string): One of `answered`, `partial`, `no_context`, `error`.

**Error responses**
- `401 Unauthorized` – missing/invalid token.
- `429 Too Many Requests` – optional, if basic rate-limiting is added.
- `5xx` – backend or model runtime failure.

---

### GET /api/auth/me

Returns information about the currently authenticated user and their role in EnterpriseRAG.

**Auth:** Required (authenticated user).

**Request:** No body.

**Successful response**
```json
{
  "id": "uuid",
  "displayName": "Jane Doe",
  "upn": "jane.doe@example.com",
  "isAdmin": true
}
```

- `id` (string): Internal EnterpriseRAG user ID.
- `displayName` (string): From Entra ID.
- `upn` (string): User principal name / email.
- `isAdmin` (boolean): Indicates access to admin endpoints.

**Error responses**
- `401 Unauthorized` – missing/invalid token.

---

### GET /api/admin/sources

Fetches the current SharePoint data source configuration.

**Auth:** Required, admin only.

**Request:** No body.

**Successful response**
```json
{
  "id": "uuid",
  "type": "sharepoint",
  "displayName": "Main SharePoint Tenant",
  "tenantId": "tenant-guid",
  "siteUrl": "https://contoso.sharepoint.com/sites/Main",
  "libraries": [
    {
      "id": "library-id",
      "name": "Documents",
      "path": "/Shared Documents"
    }
  ]
}
```

**Error responses**
- `401 Unauthorized` – missing/invalid token.
- `403 Forbidden` – user is not an admin.

---

### POST /api/admin/sources

Creates or updates the active SharePoint data source configuration (MVP assumes a single active configuration).

**Auth:** Required, admin only.

**Request body**
```json
{
  "displayName": "Main SharePoint Tenant",
  "tenantId": "tenant-guid",
  "siteUrl": "https://contoso.sharepoint.com/sites/Main",
  "libraries": [
    {
      "id": "library-id",
      "name": "Documents",
      "path": "/Shared Documents"
    }
  ]
}
```

**Successful response**
```json
{
  "id": "uuid",
  "type": "sharepoint",
  "displayName": "Main SharePoint Tenant",
  "tenantId": "tenant-guid",
  "siteUrl": "https://contoso.sharepoint.com/sites/Main",
  "libraries": [
    {
      "id": "library-id",
      "name": "Documents",
      "path": "/Shared Documents"
    }
  ]
}
```

**Error responses**
- `400 Bad Request` – invalid configuration payload.
- `401 Unauthorized` – missing/invalid token.
- `403 Forbidden` – user is not an admin.

---

### POST /api/admin/ingestion-runs

Triggers a new ingestion run using the active SharePoint configuration.

**Auth:** Required, admin only.

**Request body**
```json
{
  "mode": "full"
}
```

- `mode` (string, optional): e.g., `full` or `incremental` (default can be `incremental` in implementation).

**Successful response**
```json
{
  "id": "uuid",
  "sourceId": "uuid",
  "status": "running",
  "startedAt": "2024-01-01T12:00:00Z"
}
```

**Error responses**
- `400 Bad Request` – invalid mode.
- `401 Unauthorized` – missing/invalid token.
- `403 Forbidden` – user is not an admin.

---

### GET /api/admin/ingestion-runs

Returns recent ingestion runs and their status for monitoring.

**Auth:** Required, admin only.

**Request:** No body.

**Successful response**
```json
{
  "runs": [
    {
      "id": "uuid",
      "sourceId": "uuid",
      "status": "succeeded",
      "startedAt": "2024-01-01T12:00:00Z",
      "completedAt": "2024-01-01T12:05:00Z",
      "totalDocuments": 120,
      "processedDocuments": 120,
      "errorCount": 2
    }
  ]
}
```

**Error responses**
- `401 Unauthorized` – missing/invalid token.
- `403 Forbidden` – user is not an admin.

These endpoints cover the core MVP flows: chat, authentication, data source configuration, and ingestion monitoring. Additional endpoints (metrics, debugging, broader document introspection) can be added in later iterations as needed.

## Database Schema

This section translates the Data Models into a concrete PostgreSQL schema suitable for EnterpriseRAG, using **PostgreSQL 16.x** and **pgvector**. TypeORM will manage migrations, but the following DDL-style specification serves as the reference.

> Note: DDL is illustrative; exact names and types can be adjusted during implementation while preserving the structure and relationships.

### Extensions

- `pgvector` – for embedding vectors.

### Tables

#### users
```sql
CREATE TABLE users (
  id UUID PRIMARY KEY,
  entra_object_id TEXT UNIQUE NOT NULL,
  upn TEXT NOT NULL,
  display_name TEXT NOT NULL,
  is_admin BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_users_upn ON users (upn);
```

#### data_source_configurations
```sql
CREATE TABLE data_source_configurations (
  id UUID PRIMARY KEY,
  type TEXT NOT NULL CHECK (type = 'sharepoint'),
  display_name TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  site_url TEXT NOT NULL,
  libraries JSONB NOT NULL,
  created_by_user_id UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_dsc_tenant_site ON data_source_configurations (tenant_id, site_url);
```

#### documents
```sql
CREATE TABLE documents (
  id UUID PRIMARY KEY,
  source_id UUID NOT NULL REFERENCES data_source_configurations(id),
  source_document_id TEXT NOT NULL,
  title TEXT NOT NULL,
  path TEXT NOT NULL,
  file_type TEXT NOT NULL,
  size_bytes BIGINT,
  last_modified_at_source TIMESTAMPTZ NOT NULL,
  last_ingested_at TIMESTAMPTZ NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX idx_documents_source_doc ON documents (source_id, source_document_id);
CREATE INDEX idx_documents_last_modified ON documents (last_modified_at_source);
CREATE INDEX idx_documents_active ON documents (is_active);
```

#### document_chunks
```sql
CREATE TABLE document_chunks (
  id UUID PRIMARY KEY,
  document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  chunk_index INTEGER NOT NULL,
  content TEXT NOT NULL,
  token_count INTEGER,
  section_hint TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX idx_chunks_doc_index ON document_chunks (document_id, chunk_index);
```

#### embeddings
```sql
CREATE TABLE embeddings (
  id UUID PRIMARY KEY,
  chunk_id UUID NOT NULL UNIQUE REFERENCES document_chunks(id) ON DELETE CASCADE,
  embedding VECTOR NOT NULL,
  model_name TEXT NOT NULL,
  dimension INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Example pgvector index (exact params to be tuned during implementation)
CREATE INDEX idx_embeddings_embedding ON embeddings USING ivfflat (embedding vector_l2_ops);
```

#### ingestion_runs
```sql
CREATE TABLE ingestion_runs (
  id UUID PRIMARY KEY,
  source_id UUID NOT NULL REFERENCES data_source_configurations(id),
  started_at TIMESTAMPTZ NOT NULL,
  completed_at TIMESTAMPTZ,
  status TEXT NOT NULL CHECK (status IN ('running', 'succeeded', 'failed', 'partial')),
  total_documents INTEGER,
  processed_documents INTEGER,
  error_count INTEGER,
  triggered_by_user_id UUID REFERENCES users(id),
  log JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_ingestion_runs_source ON ingestion_runs (source_id, started_at DESC);
```

#### queries
```sql
CREATE TABLE queries (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id),
  normalized_query_hash TEXT,
  raw_query TEXT,
  response_latency_ms INTEGER,
  result_status TEXT NOT NULL CHECK (result_status IN ('answered', 'partial', 'no_context', 'error')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_queries_user_created ON queries (user_id, created_at DESC);
```

#### query_citations
```sql
CREATE TABLE query_citations (
  id UUID PRIMARY KEY,
  query_id UUID NOT NULL REFERENCES queries(id) ON DELETE CASCADE,
  document_id UUID NOT NULL REFERENCES documents(id),
  chunk_id UUID NOT NULL REFERENCES document_chunks(id),
  rank INTEGER NOT NULL,
  similarity_score DOUBLE PRECISION,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_citations_query_rank ON query_citations (query_id, rank);
```

### Schema Considerations

- **Cascade deletes:**
  - Deleting a `document` cascades to `document_chunks` and `embeddings` via foreign keys.
  - Deleting a `query` cascades to `query_citations`.
- **Soft delete vs hard delete:**
  - Documents are soft-deleted via `is_active` to retain history even if removed from SharePoint; actual rows can be pruned via maintenance jobs.
- **Performance:**
  - Vector index parameters (e.g., `lists`, `probes`) should be tuned based on dataset size and latency targets.
  - Additional indexes can be added for frequent admin queries (e.g., by `file_type` or `path`).
- **Privacy:**
  - `raw_query` can be disabled or truncated per deployment policy; `normalized_query_hash` supports analytics without storing full text.

This schema provides a solid foundation for the MVP while remaining flexible for future features such as multi-tenant support, additional data sources, or model A/B testing.

## Source Tree*

This section describes the intended repository layout for EnterpriseRAG. The codebase is organized as a simple monorepo with clear separation between frontend, backend, and shared code, without introducing a heavy monorepo framework.

### Top-level Structure

At the root of the repository:

- `frontend/` – React + TypeScript web application (chat UI and admin console).
- `backend/` – Node.js + TypeScript API service (modular monolith) with TypeORM.
- `shared/` – Shared TypeScript code (types, DTOs, API clients, configuration helpers).
- `infra/` – Infrastructure assets (Dockerfiles, docker-compose, env templates, basic scripts).
- `package.json` – Root package for dependency management and workspace configuration (if using npm/pnpm/yarn workspaces).

This keeps the structure easy to understand while supporting shared code and consistent tooling.

### Frontend Structure (`frontend/`)

Suggested layout:

- `src/`
  - `app/` – App entry, routing, global layout.
  - `components/` – Reusable UI components (chat messages, input, citation panel, tables, forms).
  - `features/`
    - `chat/` – Chat UI state, hooks, API calls to `/api/chat`.
    - `admin/` – Admin screens for sources and ingestion runs.
    - `auth/` – Integration with Entra ID redirects and session handling.
  - `lib/` – Utility functions, common hooks.
  - `types/` – Frontend-specific TypeScript types, or imports from `shared/`.
- `public/` – Static assets.

The frontend uses shared types and DTOs from `shared/` for request/response payloads (e.g., `ChatRequest`, `ChatResponse`, admin config types) to keep client and server in sync.

### Backend Structure (`backend/`)

Suggested layout:

- `src/`
  - `app.ts` / `main.ts` – Application bootstrap (HTTP server, middleware, routing).
  - `config/` – Configuration loading (env parsing, validation, per-environment settings).
  - `modules/`
    - `auth/` – Entra ID integration, token validation, user provisioning, `GET /api/auth/me`.
    - `chat/` – `POST /api/chat`, retrieval & generation orchestration.
    - `ingestion/` – Ingestion job orchestration, SharePoint Connector usage, `POST /api/admin/ingestion-runs`.
    - `admin/` – Admin APIs for `sources` and `ingestion-runs` read endpoints.
    - `sharepoint/` – SharePoint Connector abstractions (Graph/REST calls, pagination).
    - `models/` – Ollama client, embedding and chat/generation calls.
  - `entities/` – TypeORM entities (`User`, `DataSourceConfiguration`, `Document`, `DocumentChunk`, `Embedding`, `IngestionRun`, `Query`, `QueryCitation`).
  - `repositories/` – TypeORM repository wrappers or query services.
  - `routes/` – Route registration linking HTTP paths to module handlers.
  - `middleware/` – Auth, logging, error handling, request ID injection.
  - `utils/` – Shared backend utilities (logging helpers, error helpers).

This structure keeps each concern isolated while living in a single backend service (modular monolith).

### Shared Code (`shared/`)

Suggested layout:

- `src/`
  - `types/`
    - `api.ts` – Shared request/response types (chat, admin sources, ingestion runs).
    - `domain.ts` – Shared domain types (documents, citations, user profile shape).
  - `config/` – Shared configuration constants (e.g., API path prefixes, common error codes).
  - `utils/` – Pure utility functions that can be reused across frontend and backend.

The `shared/` package is consumed by both `frontend/` and `backend/` via workspace references (e.g., `"shared": "*"` in root `package.json` or equivalent), keeping a single source of truth for public API contracts.

### Infrastructure (`infra/`)

Suggested layout:

- `infra/`
  - `docker/`
    - `Dockerfile.backend`
    - `Dockerfile.frontend`
  - `docker-compose.yml` – Brings up backend, frontend, PostgreSQL, and Ollama for local/dev.
  - `env/` – Example `.env` files (e.g., `.env.backend.example`, `.env.frontend.example`).
  - `scripts/` – Simple shell/Node scripts for common tasks (e.g., db migrations, local setup).

### Tooling / Workspaces

- Use minimal JS workspaces (npm, pnpm, or yarn) to:
  - Share dependencies (e.g., TypeScript) and scripts.
  - Reference `shared/` from both `frontend/` and `backend/`.
- Keep build and test scripts simple:
  - `npm run lint`, `npm run test`, `npm run build` at root delegate into `frontend/` and `backend/`.

This source tree is intended to be straightforward for teams to navigate while supporting clear separation of responsibilities and shared code between frontend and backend.

## Infrastructure and Deployment*

This section describes how EnterpriseRAG is deployed and operated in customer environments. For the MVP, the focus is on a **single environment** per deployment (typically "prod") running via **Docker Compose**, with clear guidance for IT/DevOps teams.

### Deployment Model Overview

- **Packaging:** Backend, frontend, and supporting services (PostgreSQL, Ollama) are packaged as Docker images.
- **Orchestration (MVP):** A single `docker-compose.yml` file defines the multi-container stack.
- **Environment count:** One environment per deployment (e.g., a production-like instance). Additional environments (dev/staging) can be introduced later by reusing the same compose configuration with different env files.
- **Hosting:** On-premises servers, HP AI Stations, or GPU-enabled workstations within the customer’s network.

### Core Services in Docker Compose

A typical `docker-compose.yml` will define:

- **backend**
  - Image: EnterpriseRAG backend (Node.js + TypeScript).
  - Responsibilities: API (chat, admin, auth), ingestion, retrieval, integration with SharePoint and Ollama.
  - Ports: Exposes HTTP port (e.g., `8080`) internally; typically fronted by a reverse proxy (optional).
  - Environment:
    - Database connection (PostgreSQL DSN).
    - Ollama endpoint URL.
    - Entra ID configuration (tenant ID, client ID, etc.).
    - SharePoint app registration details.

- **frontend**
  - Image: EnterpriseRAG frontend (React build served via a simple web server such as nginx).
  - Responsibilities: Chat UI and admin console.
  - Ports: Exposes HTTP port (e.g., `3000` or `80`) for users.
  - Environment:
    - API base URL (`/api` or reverse-proxy route).

- **postgres**
  - Image: Official PostgreSQL image.
  - Responsibilities: Store operational data and embeddings (with pgvector installed/initialized).
  - Volumes: Persistent data volume for database files.
  - Environment:
    - Database name, user, password.

- **ollama**
  - Image: Ollama runtime image.
  - Responsibilities: Host **BGE-M3** (embedding) and **Qwen** (generation) models.
  - Volumes: Optional model cache or configuration volume.
  - Environment:
    - Model configuration and resource settings as required by Ollama.

### Configuration and Secrets

Configuration is provided primarily via environment variables and `.env` files:

- `infra/env/.env.backend` – backend configuration (DB, Entra ID, SharePoint, Ollama endpoint).
- `infra/env/.env.frontend` – frontend configuration (API base URL, environment name).
- `infra/env/.env.postgres` – database configuration (user, password, DB name).

**Secrets handling (MVP):**
- Sensitive values (DB password, Entra client secret, SharePoint secrets) are stored in `.env` files not committed to source control.
- IT/DevOps teams manage secure distribution and storage of these files (e.g., password-protected shares, vaults); future integrations with enterprise secret managers can be added.

### Deployment Process (Scripted docker-compose)

The typical deployment flow is:

1. **Prepare host machine**
   - Install Docker and Docker Compose.
   - Ensure GPU drivers are installed and accessible if using GPU acceleration for Ollama.

2. **Obtain images and configuration**
   - Pull or load EnterpriseRAG images (frontend, backend) from a registry or image bundle.
   - Copy `docker-compose.yml` and example env files (`.env.backend.example`, etc.) to the target host.

3. **Customize configuration**
   - IT/DevOps populates `.env` files with environment-specific values (DB credentials, Entra and SharePoint details, Ollama resource settings).
   - Optionally adjust volume paths, ports, and resource limits in `docker-compose.yml`.

4. **Start the stack**
   - Run `docker-compose up -d` (or equivalent script) to start all services.
   - Verify health via:
     - Backend health endpoint (e.g., `/api/health`).
     - Frontend accessibility over HTTP.
     - Database and Ollama connectivity logs.

5. **Operational updates**
   - To update to a new version:
     - Pull/load new images.
     - Restart the stack with `docker-compose down && docker-compose up -d`.

### Rollback Strategy (MVP)

For MVP, rollback is handled at the container image and compose level:

- Maintain tagged versions of backend/frontend images (e.g., `enterpriserag-backend:1.0.0`, `1.0.1`, etc.).
- If a deployment causes issues:
  - Stop the stack.
  - Revert image tags in `docker-compose.yml` (or image overrides) to the previous known-good version.
  - Restart the stack.
- Database migrations should be applied using versioned migration scripts; where possible, migrations should be backward compatible or include downgrade paths.

### Environments and Promotion

- **Single environment per deployment:**
  - Each customer deployment runs one environment, typically production.
  - Additional environments (e.g., internal dev/test) for the vendor team can reuse the same compose file with different `.env` files and possibly different hosts.
- **Promotion flow:**
  - Images are built and tested in a vendor-controlled environment.
  - Stable tags are provided to customers for deployment.
  - Customers apply updates manually using the scripted docker-compose flow described above.

### Security and Network Considerations

- **Network isolation:**
  - Backend, PostgreSQL, and Ollama services are not exposed directly to the internet; only the frontend (or a reverse proxy in front of it) is exposed to end users.
  - Internal Docker networks isolate backend, database, and model runtime.

- **TLS termination:**
  - TLS is typically terminated at a reverse proxy or on the frontend host (e.g., nginx, corporate gateway) in front of the `frontend` container.
  - Communication between frontend and backend should be over HTTPS where corporate policy requires it.

- **Access control:**
  - Only IT/DevOps staff should have access to the host machine and env files.

### Monitoring and Logs (Hook Points)

- Backend logs (structured JSON) are written to stdout for collection via Docker logging drivers or external log collectors.
- PostgreSQL logs are available via container logs or mounted volumes.
- Ollama logs are available via container logs and can be monitored for model/runtime issues.
- Health endpoints (e.g., `/api/health`) can be used by external monitoring systems for liveness checks.

This infrastructure and deployment approach keeps the MVP operationally simple while aligning with on-prem constraints and leaving room for future evolution to additional environments, CI/CD integration, and more advanced orchestration if needed.

## Error Handling Strategy*

This section defines how EnterpriseRAG handles errors across backend services and client interactions, with the goals of predictable behavior, good debuggability, and protection of sensitive data.

### Error Categories

Errors are grouped into the following categories:

1. **Client errors (4xx)**
   - Invalid request payloads (missing fields, wrong types).
   - Authentication failures (missing/invalid token).
   - Authorization failures (non-admin calling admin APIs).

2. **Integration errors**
   - Failures when calling external systems:
     - Microsoft Entra ID (OIDC/Graph).
     - SharePoint / Microsoft Graph APIs.
     - Ollama model runtime.
   - Network timeouts, DNS failures, connection errors.

3. **Domain / business logic errors**
   - Attempting ingestion without a valid data source configuration.
   - No documents found in configured libraries.
   - RAG pipeline unable to find sufficient context (`resultStatus = 'no_context'`).

4. **Infrastructure / system errors (5xx)**
   - Database connectivity issues.
   - Unexpected exceptions in backend code.
   - Resource exhaustion (e.g., out-of-memory, disk full) as surfaced at the app layer.

### General Handling Rules

- **Fail fast and clearly:**
  - Validate requests early (payload shape, required fields) and return 4xx errors with clear messages.
- **Never leak sensitive data:**
  - Do not log raw access tokens, secrets, or full document contents.
  - Avoid logging full user queries in error paths unless explicitly enabled by configuration.
- **Graceful degradation:**
  - In ingestion: skip problematic documents or chunks, log the errors, and continue with the rest of the batch.
  - In retrieval: if some components fail (e.g., a subset of chunks cannot be retrieved), still attempt to answer with available context, marking low confidence if necessary.
- **User-friendly messages:**
  - Frontend surfaces generic, safe messages ("Something went wrong" or "Unable to complete your request") while detailed error data stays in logs.

### Backend Error Handling Patterns

In the Node.js backend:

- Use centralized error-handling middleware to:
  - Map known error types to appropriate HTTP status codes and error payloads.
  - Ensure a consistent JSON error format across all endpoints.
- Wrap external API calls (Entra ID, SharePoint, Ollama) with:
  - Timeouts.
  - Retry policies where appropriate (e.g., transient network failures) with bounded retries.
  - Clear error classification (integration vs system).
- Distinguish between:
  - **Expected errors** (e.g., invalid input, forbidden access) – return 4xx with helpful messages.
  - **Unexpected errors** (unhandled exceptions) – return 5xx with minimal user-facing information and detailed logs.

### Logging Standards

- Use structured logging (e.g., JSON) with a consistent set of fields:
  - `timestamp`
  - `level` (e.g., `info`, `warn`, `error`)
  - `service` (e.g., `backend`)
  - `module` (e.g., `ingestion`, `chat`, `auth`)
  - `requestId` (correlated per HTTP request)
  - `userId` (where available)
  - `errorCode` (internal classification)
  - `message`
  - `details` (non-sensitive context: external system, operation, HTTP status, etc.)

- **Sensitive data redaction:**
  - Access tokens, client secrets, document contents, and full query texts should be excluded or redacted.
  - Only store hashed queries for analytics where required (see Data Models and Database Schema).

### Error Handling in Core Workflows

1. **Ingestion workflow**
   - Per-document errors (e.g., parse failure, unsupported format):
     - Log at `warn` level with document ID and high-level reason.
     - Increment error counters in `IngestionRuns`.
     - Continue processing other documents.
   - External integration failures (SharePoint, Ollama):
     - Apply short retries with backoff for transient errors.
     - On persistent failures, mark the ingestion run as `partial` or `failed` and surface summary in `IngestionRuns.log`.

2. **Chat / RAG workflow**
   - Embedding generation failures:
     - Log error and return a `5xx` response, optionally suggesting the user retry.
   - Vector search or DB failures:
     - Log error and return a `5xx` response.
   - No relevant context:
     - Return a successful `200` with `resultStatus = 'no_context'` and a user-facing message explaining that no suitable documents were found.
   - Model generation failures:
     - Log error and return a `5xx` with a generic error message.

### Frontend Behavior

- For **4xx errors** (client/auth):
  - For `401`: trigger re-authentication or show a sign-in prompt.
  - For `403`: show a clear message about missing permissions (e.g., admin-only feature).
  - For `400`: display a validation error or generic "invalid request" message.

- For **5xx errors** (server/system):
  - Display a generic error message with an option to retry.
  - Avoid exposing stack traces or internal error details.

### Observability and Debugging

- Use request IDs to correlate logs across modules and external API calls.
- Record key metrics for error monitoring (see Observability section):
  - Error rate per endpoint.
  - Ingestion run failure/partial rates.
  - Model runtime error counts.
- Provide enough structured context in logs to allow debugging without exposing sensitive content.

This error handling strategy is intended to be implemented consistently across the codebase so that developers and operators have a clear, predictable model for how failures behave and how to diagnose them.

## Coding Standards*

This section defines coding conventions for EnterpriseRAG to keep the TypeScript/Node/React codebase consistent and maintainable.

### General Principles

- Use **TypeScript** for frontend, backend, and shared packages.
- Optimize for **clarity over cleverness**; prefer straightforward, readable code.
- Keep modules **small and focused** with clear responsibilities.
- Avoid duplication by placing shared types/DTOs and utilities in `shared/`.

### Style and Linting

- Use ESLint + Prettier with a shared base configuration at the repo root.
- Enforce:
  - TypeScript `strict` mode where feasible (no implicit `any`).
  - 2-space indentation; single quotes in TS/JS; double quotes in JSON.
  - No unused variables or unreachable code.
- Do not use `console.log` in production code; use a shared logger abstraction (e.g., Pino-based) instead.

### Naming Conventions

- **Files and folders**
  - Kebab-case for files: `chat-service.ts`, `ingestion-runner.ts`.
  - Group by feature/module: `chat/`, `ingestion/`, `auth/`, `admin/`.
- **Types and interfaces**
  - PascalCase: `ChatRequest`, `UserProfile`, `IngestionRunSummary`.
- **Variables and functions**
  - camelCase: `runIngestionJob`, `buildPrompt`, `queryVector`.

### React / Frontend Guidelines

- Use **function components + hooks** only (no class components).
- Keep API calls in dedicated modules or hooks (e.g., `chatApi`, `useChat`), not directly in UI components.
- Use React Query (or similar) for server state; avoid unnecessary global stores.
- Favor smaller, composable components and extract presentational components when it improves readability and reuse.

### Backend / Node.js Guidelines

- Organize backend into feature modules (`auth`, `chat`, `ingestion`, `admin`, `sharepoint`, `models`).
- Keep HTTP handlers/controllers thin; push business rules into services.
- Use shared DTOs from `shared/` for request/response shapes and validate input with a schema library.
- Wrap external systems in adapters (`SharePointClient`, `OllamaClient`) to isolate integration logic.
- Avoid mutable singletons for shared state; prefer dependency injection or factory functions.

---

## Test Strategy and Standards*

This section defines how testing will be approached for EnterpriseRAG. MVP emphasis is on **unit tests** with light integration tests where they provide high value.

### Testing Philosophy

- Focus tests on **core logic** (ingestion decisions, retrieval and ranking, prompt construction) rather than UI details.
- Keep tests **fast, deterministic, and isolated**; avoid real network calls in automated tests.

### Test Types

- **Unit tests (primary focus)**
  - Backend services for:
    - Chunking and ingestion control flow (new vs updated vs unchanged documents).
    - Vector retrieval and ranking logic.
    - Prompt construction and context truncation.
  - Frontend logic for:
    - Chat hooks and state management.
    - Admin views and basic interactions.

- **Light integration tests (recommended)**
  - Repository-level tests against a local Postgres instance or test database.
  - At least one `/api/chat` end-to-end smoke test using stubbed/mocked SharePoint and Ollama integrations.

### Organization and Tooling

- Mirror the source tree for tests:
  - `backend/src/modules/chat/__tests__/chat-service.spec.ts`
  - `frontend/src/features/chat/__tests__/ChatView.spec.tsx`
- Use a single test framework (e.g., Jest or Vitest) across frontend and backend for consistency.
- Use test doubles/mocks for external systems (Entra ID, Microsoft Graph/SharePoint, Ollama).

### Coverage Expectations

- Aim for unit test coverage on:
  - Ingestion pipeline decisions and error paths.
  - Retrieval and ranking logic.
  - Prompt builder and error handling around model calls.
- Do not pursue 100% coverage; focus on correctness in critical flows and high-severity failure modes.

---

## Security*

This section consolidates the core security practices for EnterpriseRAG. Security concerns are woven throughout the architecture but summarized here for clarity.

### Principles

- **Least privilege:** each service and identity gets only the access it needs.
- **Defense in depth:** multiple layers of protection across auth, access control, logging, and infrastructure.
- **No sensitive data leakage:** avoid exposing secrets, tokens, or document contents outside controlled surfaces.

### Authentication and Identity

- Use **Microsoft Entra ID (OIDC)** for all user authentication.
- Backend validates tokens on all protected endpoints and maps Entra `objectId` and UPN to internal `users` records.
- Admin access is controlled via the `is_admin` flag (and can later be tied to Entra groups if required).

### Authorization and Access Control

- SharePoint remains the **source of truth** for document access.
- For MVP:
  - Limit ingestion to agreed SharePoint libraries that are in scope for EnterpriseRAG.
  - Design retrieval to avoid exposing content from outside that scope.
- As integration matures, retrieval can evolve to more granular document-level permission checks aligned with SharePoint ACLs.

### Data Protection

- All secrets (database, Entra, SharePoint, Ollama) are provided via environment variables or deployment-time configuration; no secrets in source control.
- PostgreSQL is only accessible from the backend container; users never connect directly.
- TLS termination is handled by a reverse proxy or frontend host according to customer policies; traffic between frontend and backend should use HTTPS where required.

### Logging and Privacy

- Logs must not contain:
  - Raw access tokens or secrets.
  - Full document contents.
  - Full user queries unless explicitly enabled by configuration.
- Default behavior is to store **hashed queries** for analytics; full query text storage is an opt-in.
- Operational logs are restricted to authorized operators and may be forwarded into the customer’s centralized logging platform.

### Dependencies and Supply Chain

- Use lockfiles and trusted registries for npm packages.
- Regularly review and remediate vulnerabilities (e.g., via `npm audit` or enterprise tooling).
- Avoid unmaintained or unvetted third-party libraries, especially for security-sensitive areas.

---

## Next Steps*

This section outlines the immediate next actions to move from architecture to implementation.

### Finalize Open Choices

- Decide between **Express** or **Fastify** as the backend HTTP framework.
- Choose a UI component library (e.g., **MUI** or **Chakra**) for the React frontend.
- Select a CI system (e.g., **GitHub Actions**) and define baseline pipelines (lint, test, build, image build).

### Bootstrap the Repository

- Create the monorepo structure with `frontend/`, `backend/`, `shared/`, and `infra/` as defined in the Source Tree section.
- Initialize:
  - TypeScript configuration.
  - ESLint/Prettier with shared rules.
  - Jest or Vitest for tests in both frontend and backend.
  - Dockerfiles for frontend and backend and a `docker-compose.yml` that includes Postgres and Ollama.

### Implement High-Priority Epics

- Start with:
  - **Foundation & Core Infrastructure** (monorepo setup, basic services, PostgreSQL/pgvector, minimal `/api/chat`).
  - **Document Ingestion & Indexing (SharePoint MVP)**.
  - **Retrieval, RAG Pipeline & Answer Generation**.
- Incorporate Security and Observability practices from their sections as features are built, rather than deferring them entirely to later epics.

### Validate in a Real Environment

- Deploy EnterpriseRAG to a representative on-prem environment using Docker Compose.
- Validate:
  - Ingestion throughput and stability on real document libraries.
  - Query latency and answer quality with BGE-M3 and Qwen on target hardware.
  - Entra ID and SharePoint integration inside an actual customer tenant.
- Use pilot feedback to refine:
  - Chunking and retrieval strategies.
  - Admin UX for ingestion monitoring.
  - Operational runbooks and troubleshooting guides for IT.

