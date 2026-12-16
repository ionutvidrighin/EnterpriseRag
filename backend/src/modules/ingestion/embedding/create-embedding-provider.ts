import type { AppConfig } from '../../../config';
import { FakeEmbeddingProvider } from './fake-embedding-provider';
import type { EmbeddingProvider } from './embedding-provider';
import { OllamaEmbeddingProvider } from './ollama-embedding-provider';

export const createEmbeddingProvider = (config: AppConfig): EmbeddingProvider =>
  config.embeddingProvider === 'fake'
    ? new FakeEmbeddingProvider()
    : new OllamaEmbeddingProvider({
        baseUrl: config.ollamaBaseUrl,
        model: config.embeddingModel,
        timeoutMs: config.embeddingTimeoutMs,
      });
