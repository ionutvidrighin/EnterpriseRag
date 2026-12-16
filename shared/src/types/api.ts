export interface ChatRequest {
  query: string;
}

export interface Citation {
  documentId: string;
  title: string;
  snippet?: string;
}

export interface ChatMeta {
  latencyMs: number;
  resultStatus: string;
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
