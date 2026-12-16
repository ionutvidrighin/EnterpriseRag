import { EMBEDDING_DIMENSION, EmbeddingError, type EmbeddingProvider } from './embedding-provider';

export interface OllamaProviderOptions {
  baseUrl: string;
  model: string;
  timeoutMs: number;
  fetchImpl?: typeof fetch;
}

export class OllamaEmbeddingProvider implements EmbeddingProvider {
  readonly name = 'ollama';
  readonly dimension = EMBEDDING_DIMENSION;
  readonly model: string;
  private readonly url: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: OllamaProviderOptions) {
    this.model = options.model;
    this.url = `${options.baseUrl.replace(/\/+$/, '')}/api/embed`;
    this.timeoutMs = options.timeoutMs;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async embed(texts: string[]): Promise<number[][]> {
    let response: Response;
    try {
      response = await this.fetchImpl(this.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: this.model, input: texts }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      const name = (err as { name?: string } | null)?.name;
      if (name === 'TimeoutError' || name === 'AbortError') {
        throw new EmbeddingError('TIMEOUT', true);
      }
      throw new EmbeddingError('UNAVAILABLE', false);
    }
    if (response.status === 404) throw new EmbeddingError('MODEL_NOT_FOUND', false);
    if (!response.ok) {
      const transient = response.status >= 500 || response.status === 429;
      throw new EmbeddingError('HTTP_ERROR', transient);
    }
    let body: unknown;
    try {
      body = await response.json();
    } catch (err) {
      const name = (err as { name?: string } | null)?.name;
      if (name === 'TimeoutError' || name === 'AbortError') {
        throw new EmbeddingError('TIMEOUT', true);
      }
      throw new EmbeddingError('BAD_RESPONSE', false);
    }
    const embeddings = (body as { embeddings?: unknown } | null)?.embeddings;
    if (!Array.isArray(embeddings) || embeddings.length !== texts.length) {
      throw new EmbeddingError('BAD_RESPONSE', false);
    }
    for (const vector of embeddings) {
      if (!Array.isArray(vector)) throw new EmbeddingError('BAD_RESPONSE', false);
      if (vector.length !== this.dimension) {
        throw new EmbeddingError(
          'DIMENSION_MISMATCH',
          false,
          `The embedding model returned vectors of size ${vector.length}, expected ${this.dimension}`,
        );
      }
      if (!vector.every((n) => typeof n === 'number' && Number.isFinite(n))) {
        throw new EmbeddingError('BAD_RESPONSE', false);
      }
    }
    return embeddings as number[][];
  }
}
