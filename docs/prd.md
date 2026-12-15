## Goals and Background Context*

### Goals
- Reduce the time enterprise employees spend searching for internal information by providing a conversational, RAG-powered assistant.
- Enable secure, on-premises use of advanced language models so sensitive company data never has to leave the organization’s infrastructure.
- Improve the accuracy and consistency of answers employees receive by grounding responses in internal documents with clear citations.
- Increase productivity and decision-making speed for knowledge workers across departments (IT, operations, finance, HR, legal, engineering, support, management).
- Establish Insight AI as the central, trusted interface for accessing and exploring organizational knowledge.

### Background Context
Insight AI is being built in response to the limitations of manual, document-centric search workflows currently common in mid-sized and large enterprises. Today, employees rely heavily on platforms like SharePoint and other document repositories, often spending significant time browsing folders, opening multiple files, and scanning lengthy content to find answers.

This approach leads to time loss, inconsistent access to institutional knowledge, and frustration when relevant information is hard to surface quickly. Traditional keyword search fails to provide semantic understanding, natural-language questioning, or concise summaries of complex documents. At the same time, many organizations are reluctant to adopt cloud-only AI solutions due to data residency, privacy, and compliance concerns.

Insight AI addresses these gaps by offering a self-hosted, containerized AI workspace that runs on GPU-enabled workstations, HP AI Stations, or compatible on-premises servers. It connects locally hosted language models to internal document sources (starting with SharePoint) and uses Retrieval Augmented Generation to deliver concise, source-grounded answers. This combination of on-premises deployment, RAG-based search, and answer-centric UX is intended to significantly reduce search time, improve confidence in responses, and align with enterprise requirements for control, security, and predictable costs.


## Requirements*

### Functional Requirements
- The system MUST provide a chat-based interface where users can ask natural-language questions about internal company information.
- The system MUST integrate with at least one internal document source for MVP, starting with SharePoint document libraries.
- The system MUST ingest, chunk, and index documents from the connected source into a searchable store suitable for RAG.
- The system MUST perform semantic retrieval over the indexed content to identify the most relevant chunks for a given user query.
- The system MUST generate answers using a locally hosted language model, combining retrieved chunks with the user’s query.
- The system MUST display citations and links back to the underlying source documents for each answer.
- The system MUST allow admins to configure which SharePoint sites or libraries are included in the index.
- The system MUST support periodic re-indexing or incremental updates so new or updated documents become searchable without full re-ingest.
- The system MUST log queries and system errors for operational monitoring (excluding sensitive query content where required by policy).

### Non-Functional Requirements
- The system SHOULD respond to typical chat queries within a target latency suitable for interactive use (suggested: p95 under 5 seconds end-to-end, to be validated by the team).
- The system MUST run fully within the organization’s infrastructure (on-premises or tightly controlled environment) without sending document content to external cloud services.
- The system MUST support deployment via containers (e.g., Docker) to simplify installation and operations.
- The system MUST support running on GPU-enabled workstations, HP AI Stations, or compatible on-premises servers.
- The system SHOULD be designed so that the RAG pipeline (ingestion, retrieval, generation) can be monitored and troubleshooted by IT/DevOps teams.
- The system SHOULD be resilient to individual document failures during ingestion (e.g., skip or flag problematic files without stopping the entire indexing job).
- The system MUST enforce access controls consistent with the connected document source (e.g., SharePoint permissions) so users cannot see content they are not authorized to access.
- The system SHOULD be designed to allow swapping or upgrading the underlying language model with minimal changes to the surrounding application.
- The system SHOULD capture basic usage metrics (e.g., number of queries, active users, indexing status) to inform future improvements, while respecting privacy and compliance requirements.


## User Interface Design Goals*

### Overall UX Vision
Provide a simple, focused chat-centric workspace where enterprise knowledge workers can ask questions and receive trustworthy, source-grounded answers. The interface should feel familiar to users of modern chat tools while clearly emphasizing that responses are based on internal company documents, not generic web content.

### Key Interaction Paradigms
- A primary chat pane where users type questions and view AI responses.
- Inline citations and expandable source snippets within responses so users can quickly verify information in the original documents.
- A collapsible sidebar or panel to show recent conversations, pinned threads, or key queries.
- Clear system states and feedback for long-running operations such as initial indexing or large re-ingest jobs.

### Core Screens and Views
- **Main Chat Workspace:** central view for asking questions, viewing answers, and navigating cited documents.
- **Document Source & Index Status View (Admin):** shows connected sources (e.g., SharePoint), indexing progress, and recent ingestion errors.
- **Basic Settings View (Admin):** minimal configuration screens for choosing document sources, setting indexing schedules, and managing model/runtime options.

### Target Device and Platforms
- Primary: **Web Responsive** experience optimized for desktop browsers used in enterprise environments.
- Secondary: Usable on modern laptop and tablet browsers; dedicated mobile apps are out of scope for MVP but should not be blocked by core design decisions.

### Accessibility
- Aim for **WCAG AA**-aligned practices where practical (e.g., sufficient contrast, keyboard navigation, descriptive labels), recognizing that full formal certification may come post-MVP.


## Technical Assumptions*

### Repository Structure
- The codebase will be organized as a **Monorepo**, containing both frontend and backend services. This simplifies shared configuration, cross-service refactors, and coordinated releases for the MVP.

### Service Architecture
- The solution will follow a **microservices-oriented architecture** even within the monorepo, with clear separation of responsibilities between at least two main domains:
  - **Document Ingestion Service**
    - Responsibilities: connect to document sources (initially SharePoint), load documents, extract text, chunk content, generate embeddings, and store embeddings in the vector store.
  - **Retrieval and Generation Service**
    - Responsibilities: handle chat queries, generate query embeddings, perform vector similarity search, build the augmented prompt, call the chosen generation model, and return answers with cited sources.
- Additional internal services (e.g., admin/configuration API, monitoring/metrics) may be added later but are not required for MVP.

### Technology Stack
- **Frontend**: React.js
  - Rationale: widely adopted, strong ecosystem, and suitable for building a responsive, chat-centric web UI used in enterprise environments.
- **Backend**: Node.js
  - Rationale: good fit for building API services, strong support for HTTP/REST and real-time interactions, and a large ecosystem of libraries for integration and infrastructure.
- **Database and Vector Store**: PostgreSQL with pgvector
  - Rationale: a single, robust relational database for operational data combined with pgvector to store and query vector embeddings, reducing the need for a separate specialized vector database in the MVP.
- **Containerization**: Docker
  - Rationale: consistent packaging and deployment across on-prem servers, HP AI Stations, and GPU-enabled workstations; aligns with IT expectations for self-hosted applications.

### Deployment Targets
- Primary deployment model: **Docker-based** deployment within the customer’s own infrastructure.
- Supported environments include:
  - On-premises servers managed by the customer’s IT team.
  - HP AI Stations and GPU-enabled workstations used as local AI infrastructure.
- Orchestration for MVP is assumed to be **Docker or Docker Compose**; Kubernetes and more advanced orchestration can be considered post-MVP if needed.

### Testing Requirements
- Target level: **Unit Only** for MVP.
  - Each microservice will include unit tests for core business logic (e.g., ingestion pipeline steps, retrieval and ranking logic, prompt construction).
  - Higher-level integration and end-to-end testing may be added in later iterations once the architecture stabilizes.

### Other Technical Assumptions
- The system will rely on locally hosted language models or tightly controlled model endpoints that do not send document content to external third-party clouds, in line with the self-hosted and privacy-focused positioning.
- Access control and permissions will be aligned with the connected document source (e.g., SharePoint), leveraging its existing auth model where feasible.


## Epic List*

1. **Epic 1: Foundation & Core Infrastructure**  
   Establish the monorepo, core services (ingestion and retrieval/generation), basic data models, and a simple health-check chat endpoint deployed via Docker.

2. **Epic 2: Document Ingestion & Indexing (SharePoint MVP)**  
   Implement the end-to-end ingestion pipeline from SharePoint to PostgreSQL/pgvector, including text extraction, chunking, embedding generation, and incremental re-indexing.

3. **Epic 3: Retrieval, RAG Pipeline & Answer Generation**  
   Build the retrieval and generation service that takes user questions, performs semantic search over embeddings, constructs augmented prompts, and returns cited answers.

4. **Epic 4: Chat UI & Admin Console**  
   Deliver the React-based chat interface for end users and a minimal admin view for configuring sources and monitoring ingestion/index status.

5. **Epic 5: Security, Access Control & On-Prem Deployment Hardening**  
   Align access control with SharePoint permissions, lock down on-prem deployment, and ensure configs/logging are ready for enterprise environments.

6. **Epic 6: Observability, Metrics & Stabilization**  
   Add basic usage and system metrics, error handling, and harden the system for initial production rollout.


## Epic Details*

### Epic 1: Foundation & Core Infrastructure
**Expanded goal:** Establish the initial Insight AI codebase, core backend services, and a minimal chat endpoint running in Docker, so the team has a production-like foundation on which to build ingestion, RAG, and UI features.

**Story 1.1: Initialize monorepo and basic project scaffolding**  
Set up the monorepo structure with separate folders for frontend and backend services, shared configuration, and a basic CI check to ensure the project builds and tests run.

- Acceptance Criteria:
  - Monorepo created with clear directory structure for frontend, backend, and shared utilities.
  - Initial package and build configuration committed for React frontend and Node.js backend.
  - Basic CI workflow configured to run linting and unit tests on each commit to main.

**Story 1.2: Create backend service skeletons for ingestion and retrieval/generation**  
Introduce two backend services within the monorepo (Document Ingestion Service and Retrieval/Generation Service) with basic routing, health endpoints, and shared configuration.

- Acceptance Criteria:
  - Document Ingestion Service and Retrieval/Generation Service exist as separate services within the monorepo.
  - Each service exposes a `/health` endpoint returning a simple JSON status.
  - Shared configuration (e.g., environment variable handling, logging setup) is used consistently across both services.

**Story 1.3: Set up PostgreSQL with pgvector and basic schema**  
Provision PostgreSQL and configure pgvector, along with an initial schema to support storing documents, chunks, and embeddings.

- Acceptance Criteria:
  - PostgreSQL instance is defined and reachable from backend services in local and Docker-based environments.
  - pgvector extension is installed and enabled.
  - Initial tables exist for documents, document chunks, and embeddings, with basic indexes in place.

**Story 1.4: Implement a minimal chat endpoint returning a canned response**  
Create a simple chat API endpoint in the Retrieval/Generation Service that accepts a user question and returns a static but well-structured response, to validate the request/response flow.

- Acceptance Criteria:
  - Chat endpoint exists (e.g., `POST /chat`) accepting a question payload.
  - Endpoint returns a static JSON response structure that includes fields for answer text and citation placeholders.
  - Endpoint is reachable in local and Docker-based environments.

**Story 1.5: Dockerize core services and database**  
Create Docker configurations for the backend services and PostgreSQL so the core system can be run via Docker/Docker Compose.

- Acceptance Criteria:
  - Dockerfiles exist for the backend services.
  - A Docker Compose (or equivalent) configuration brings up the backend services and PostgreSQL together.
  - The `/health` and chat endpoints are reachable when the stack is started via Docker.

### Epic 2: Document Ingestion & Indexing (SharePoint MVP)
**Expanded goal:** Deliver a reliable ingestion pipeline from SharePoint into PostgreSQL/pgvector so that internal documents are discoverable as vector embeddings, ready to power retrieval and answer generation in later epics.

**Story 2.1: Connect to SharePoint and list accessible document libraries**  
Implement a basic integration with SharePoint that authenticates, discovers accessible sites/libraries, and returns them for selection.

- Acceptance Criteria:
  - Service can authenticate to a test SharePoint instance using configured credentials.
  - API endpoint or internal function lists available sites/libraries the integration account can access.
  - Errors for invalid credentials or permissions are surfaced clearly in logs.

**Story 2.2: Fetch documents and extract raw text**  
Add functionality to fetch documents from selected SharePoint libraries and extract their textual content for downstream processing.

- Acceptance Criteria:
  - Service can iterate over documents in selected libraries and fetch file content.
  - Text is extracted for common file types needed for MVP (e.g., DOCX, PDF where feasible, TXT).
  - Failures for individual documents (e.g., unsupported format) are logged without stopping the entire run.

**Story 2.3: Implement chunking strategy for documents**  
Introduce a configurable chunking strategy to split extracted text into semantically meaningful chunks suitable for embedding.

- Acceptance Criteria:
  - Chunking logic splits documents into chunks based on size and simple structural cues (e.g., paragraphs, headings) within defined limits.
  - Chunk size and overlap parameters are configurable.
  - Chunks are associated with their source document and position.

**Story 2.4: Generate embeddings and store them in PostgreSQL/pgvector**  
Integrate with the chosen local or controlled embedding model to generate embeddings for each chunk and persist them in pgvector.

- Acceptance Criteria:
  - Embeddings are generated for all chunks using a configured embedding model.
  - Embeddings are stored in a pgvector column with appropriate indexing for similarity search.
  - Failures during embedding generation are logged and do not halt processing of other chunks.

**Story 2.5: Support incremental re-indexing of updated or new documents**  
Enable the ingestion pipeline to detect new or updated documents and re-process only those, avoiding a full re-ingestion.

- Acceptance Criteria:
  - The system can identify documents that are new or modified since the last run (e.g., via timestamps or change tokens).
  - Only new/updated documents are fetched, chunked, and re-embedded.
  - Old chunks and embeddings for updated documents are retired or updated appropriately.

### Epic 3: Retrieval, RAG Pipeline & Answer Generation
**Expanded goal:** Implement the end-to-end retrieval and generation flow so that user questions are turned into semantically-grounded answers with clear citations to internal documents.

**Story 3.1: Implement semantic search over embeddings**  
Add an API in the Retrieval/Generation Service that performs vector similarity search over stored embeddings and returns the top matching chunks for a given query vector.

- Acceptance Criteria:
  - API accepts a query embedding and returns a ranked list of chunk IDs and similarity scores.
  - Query-time parameters (e.g., top-k) are configurable.
  - Performance is sufficient for interactive use on a representative dataset.

**Story 3.2: Build query embedding generation for user questions**  
Integrate with the embedding model to generate embeddings for user questions prior to similarity search.

- Acceptance Criteria:
  - Chat endpoint generates an embedding for each incoming user question.
  - The generated embedding is passed to the semantic search API and results are returned.
  - Errors in embedding generation are handled gracefully and logged.

**Story 3.3: Construct augmented prompts from retrieved chunks**  
Define a prompt construction strategy that combines the user question and relevant chunks into an augmented prompt for the generation model.

- Acceptance Criteria:
  - Prompt construction logic selects and formats retrieved chunks into a prompt template.
  - The prompt includes clear instructions to ground answers in the provided context and to cite sources.
  - Prompt size limits are considered to avoid exceeding model context constraints.

**Story 3.4: Integrate with the generation model and return answers**  
Connect the Retrieval/Generation Service to the chosen local or controlled language model and return answers based on the augmented prompt.

- Acceptance Criteria:
  - Chat endpoint calls the generation model with the augmented prompt and receives an answer.
  - Response is returned to the caller with answer text and a mapping to the underlying source chunks.
  - Basic error handling and timeouts are implemented for model calls.

**Story 3.5: Attach citations and source metadata to responses**  
Enhance the chat response structure to include citations and source metadata for each answer, so the UI can display them.

- Acceptance Criteria:
  - Each answer includes a list of citations referencing documents and chunk positions.
  - Citations include enough metadata for the frontend to display source titles and, where appropriate, deep links.
  - Responses without sufficient retrieved context are flagged (e.g., low-confidence or fallback messaging).

### Epic 4: Chat UI & Admin Console
**Expanded goal:** Provide a React-based chat experience and minimal admin console so end users can ask questions and see cited answers, and admins can configure sources and monitor ingestion/index health.

**Story 4.1: Implement basic chat UI shell**  
Create the main chat layout in React, including message list, input box, and basic styling aligned with enterprise usage.

- Acceptance Criteria:
  - Chat screen displays a scrollable list of messages and a fixed input area.
  - User can type and submit questions; placeholder responses are rendered in the conversation.
  - Layout is responsive on typical desktop browser sizes.

**Story 4.2: Connect chat UI to backend chat endpoint**  
Wire the chat UI to call the Retrieval/Generation Service chat endpoint and display real responses.

- Acceptance Criteria:
  - Submitting a question triggers an API call to the backend chat endpoint.
  - The returned answer text appears in the conversation stream.
  - Loading and error states are handled and surfaced to the user.

**Story 4.3: Display citations and source details in the UI**  
Enhance the chat UI so users can view citations and basic source details associated with each answer.

- Acceptance Criteria:
  - Answers display citation markers and a way to expand or view source information (e.g., document title, snippet).
  - Users can identify which parts of the answer come from which documents.
  - UI behavior when citations are missing or low-confidence is clearly communicated.

**Story 4.4: Create minimal admin view for source configuration**  
Provide an admin screen to configure SharePoint source selection and trigger ingestion runs.

- Acceptance Criteria:
  - Admin view lists available SharePoint sites/libraries retrieved from the backend.
  - Admin can select which sources to include and save configuration.
  - Admin can initiate or schedule ingestion runs from the UI (even if scheduling is basic for MVP).

**Story 4.5: Add ingestion/index status dashboard**  
Expose basic ingestion and index status so admins can see whether the system is up to date.

- Acceptance Criteria:
  - Admin view shows recent ingestion runs, status (success/failure), and basic counts (documents/chunks processed).
  - Index freshness or last-run timestamp is visible.
  - Errors or failed runs are surfaced with enough detail for initial troubleshooting.

### Epic 5: Security, Access Control & On-Prem Deployment Hardening
**Expanded goal:** Ensure Insight AI can be safely deployed in enterprise on-prem environments by aligning access control with SharePoint permissions and hardening configuration, logging, and network exposure.

**Story 5.1: Align document access with SharePoint permissions**  
Enforce that users only see answers based on documents they are authorized to access in SharePoint.

- Acceptance Criteria:
  - Backend services identify the requesting user (e.g., via SSO or token) and map them to a SharePoint identity or equivalent permission model.
  - Retrieval results are filtered so chunks from unauthorized documents are not returned.
  - Behavior for users with no access to relevant documents is clearly defined (e.g., safe fallback messages).

**Story 5.2: Secure configuration and secrets management**  
Implement a secure approach for managing configuration and secrets (e.g., credentials for SharePoint, database, and models).

- Acceptance Criteria:
  - Sensitive configuration values (e.g., passwords, tokens) are not hard-coded and are loaded from environment variables or secure configuration mechanisms.
  - Documentation exists for how to configure secrets in target on-prem environments.
  - Logs do not print secrets or sensitive configuration values.

**Story 5.3: Harden network exposure and service endpoints**  
Define and implement recommended network exposure patterns for services and admin endpoints.

- Acceptance Criteria:
  - Clear guidance exists on which services/endpoints should be internally accessible only.
  - Admin endpoints are protected (e.g., authentication/authorization enforced).
  - Default deployment configuration avoids exposing internal services directly to the internet.

**Story 5.4: Logging and auditability for security-relevant events**  
Extend logging to cover security-relevant events and basic auditability.

- Acceptance Criteria:
  - Access attempts (successful and failed) to admin features are logged with non-sensitive metadata.
  - Security-relevant configuration changes (e.g., source selection) are recorded.
  - Log formats support downstream integration with enterprise logging/monitoring tools.

**Story 5.5: On-prem deployment checklist and documentation**  
Produce a deployment checklist and basic documentation to help enterprise IT deploy Insight AI securely on-prem.

- Acceptance Criteria:
  - Deployment guide covers Docker-based deployment, network ports, secrets configuration, and minimum hardware requirements.
  - Security considerations and recommended hardening steps are documented.
  - Checklist is validated by running through a test deployment.

### Epic 6: Observability, Metrics & Stabilization
**Expanded goal:** Provide basic observability and stabilization so teams can monitor system health, usage, and failures, and address issues before expanding scope beyond MVP.

**Story 6.1: Add structured logging across services**  
Ensure all backend services emit structured logs suitable for centralized collection and analysis.

- Acceptance Criteria:
  - Logging library is standardized across services.
  - Logs include consistent fields (e.g., timestamp, service name, request ID, log level).
  - Error paths and key operations (ingestion, retrieval, generation) log meaningful messages without leaking sensitive content.

**Story 6.2: Expose basic health and readiness endpoints**  
Add health and readiness endpoints that reflect service status and key dependencies (database, model runtime).

- Acceptance Criteria:
  - Each service exposes a health endpoint indicating service status and dependency checks.
  - Health endpoints are used by deployment scripts or orchestrators for basic health checks.
  - Documentation explains how to interpret health statuses.

**Story 6.3: Implement basic usage metrics**  
Capture high-level usage metrics to understand how Insight AI is being used.

- Acceptance Criteria:
  - Metrics recorded for number of queries, active users (approximate), and ingestion runs.
  - Metrics storage does not include raw question text or sensitive document content.
  - Metrics are accessible via an endpoint or simple dashboard suitable for MVP.

**Story 6.4: Track ingestion and retrieval errors for triage**  
Improve error tracking so teams can identify and address ingestion and retrieval issues.

- Acceptance Criteria:
  - Ingestion errors (per document or batch) are captured with non-sensitive details to support debugging.
  - Retrieval/generation failures are logged with error categories and basic context.
  - Admin view or logs allow operators to see recent failures and their frequency.

**Story 6.5: Stabilization and bug-fix sweep pre-MVP release**  
Allocate time to fix critical bugs and polish rough edges discovered during initial testing.

- Acceptance Criteria:
  - List of MVP-blocking bugs is tracked and addressed.
  - Smoke tests across core flows (ingestion, retrieval, chat UI, admin console) pass consistently.
  - Known limitations and open issues are documented for stakeholders.

