import type { NextFunction, Request, Response } from 'express';
import type { ChatRequest, ChatResponse, ModuleHealth } from '@enterprise-rag/shared';
import { HttpError } from '../../middleware/http-error';
import type { ChatService } from './chat-service';

const MAX_QUERY_LENGTH = 2000;

const parseChatRequest = (body: unknown): ChatRequest => {
  const query =
    typeof body === 'object' && body !== null ? (body as { query?: unknown }).query : undefined;
  if (typeof query !== 'string') {
    throw new HttpError(400, 'INVALID_REQUEST', 'Invalid request body', [
      { field: 'query', problem: 'required string' },
    ]);
  }
  const trimmed = query.trim();
  if (trimmed.length === 0) {
    throw new HttpError(400, 'INVALID_REQUEST', 'Invalid request body', [
      { field: 'query', problem: 'must not be empty' },
    ]);
  }
  if (trimmed.length > MAX_QUERY_LENGTH) {
    throw new HttpError(400, 'INVALID_REQUEST', 'Invalid request body', [
      { field: 'query', problem: `must be at most ${MAX_QUERY_LENGTH} characters` },
    ]);
  }
  return { query: trimmed };
};

export class ChatController {
  constructor(private readonly service: ChatService) {}

  getHealth(): ModuleHealth {
    return this.service.getHealth();
  }

  postChat = async (
    req: Request,
    res: Response<ChatResponse>,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.is('application/json')) {
        throw new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Content-Type must be application/json');
      }
      const result = await this.service.answer(parseChatRequest(req.body));
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  };
}
