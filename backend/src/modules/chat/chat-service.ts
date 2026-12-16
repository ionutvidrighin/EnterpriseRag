import type { ChatRequest, ChatResponse, ModuleHealth } from '@enterprise-rag/shared';
import type { ModuleContext } from '../module';

export type ChatAnswer = Omit<ChatResponse, 'meta'> & {
  resultStatus: ChatResponse['meta']['resultStatus'];
};

/** Seam for later epics: replace with retrieval + generation without changing the API contract. */
export type AnswerGenerator = (request: ChatRequest) => Promise<ChatAnswer>;

export const cannedAnswer: AnswerGenerator = () =>
  Promise.resolve({
    answer: 'This is a placeholder answer. Retrieval and generation are not implemented yet.',
    citations: [
      {
        documentId: '00000000-0000-0000-0000-000000000000',
        documentTitle: 'Placeholder document',
        snippet: 'Placeholder citation returned by the canned chat response.',
        path: 'placeholder',
        rank: 1,
      },
    ],
    resultStatus: 'answered',
  });

export class ChatService {
  constructor(
    private readonly ctx: ModuleContext,
    private readonly generate: AnswerGenerator = cannedAnswer,
  ) {}

  getHealth(): ModuleHealth {
    return { status: this.ctx.config ? 'ok' : 'degraded' };
  }

  async answer(request: ChatRequest): Promise<ChatResponse> {
    const start = Date.now();
    const { resultStatus, ...rest } = await this.generate(request);
    return { ...rest, meta: { latencyMs: Date.now() - start, resultStatus } };
  }
}
