import type { ModuleHealth } from '@enterprise-rag/shared';
import type { ChatService } from './chat-service';

export class ChatController {
  constructor(private readonly service: ChatService) {}

  getHealth(): ModuleHealth {
    return this.service.getHealth();
  }
}
