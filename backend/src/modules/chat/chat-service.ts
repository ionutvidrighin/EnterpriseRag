import type { ModuleHealth } from '@enterprise-rag/shared';
import type { ModuleContext } from '../module';

export class ChatService {
  constructor(private readonly ctx: ModuleContext) {}

  getHealth(): ModuleHealth {
    return { status: this.ctx.config ? 'ok' : 'degraded' };
  }
}
