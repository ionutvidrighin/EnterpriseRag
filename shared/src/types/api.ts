export interface ChatRequest {
  query: string;
}

export interface Citation {
  documentId: string;
  documentTitle: string;
  snippet?: string;
  path?: string;
  rank?: number;
}

export type ChatResultStatus = 'answered' | 'partial' | 'no_context' | 'error';

export interface ChatMeta {
  latencyMs: number;
  resultStatus: ChatResultStatus;
}

export interface ChatResponse {
  answer: string;
  citations: Citation[];
  meta: ChatMeta;
}

export interface ErrorResponse {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export interface ModuleHealth {
  status: 'ok' | 'degraded';
}

export interface HealthResponse {
  status: 'ok' | 'degraded';
  modules?: Record<string, ModuleHealth>;
}
