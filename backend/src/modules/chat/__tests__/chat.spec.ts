import { loadConfig } from '../../../config';
import { ChatController } from '../chat-controller';
import { ChatService } from '../chat-service';
import { createChatModule } from '..';

const ctx = { config: loadConfig({}) };

describe('chat module', () => {
  it('service reports ok', () => {
    expect(new ChatService(ctx).getHealth()).toEqual({ status: 'ok' });
  });

  it('controller delegates to the service', () => {
    const service = new ChatService(ctx);
    jest.spyOn(service, 'getHealth').mockReturnValue({ status: 'degraded' });
    expect(new ChatController(service).getHealth()).toEqual({ status: 'degraded' });
  });

  it('bootstraps with name, router and healthy status', () => {
    const m = createChatModule(ctx);
    expect(m.name).toBe('chat');
    expect(typeof m.router).toBe('function');
    expect(m.getHealth()).toEqual({ status: 'ok' });
  });
});
