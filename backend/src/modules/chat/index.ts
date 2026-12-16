import type { AppModule, ModuleFactory } from '../module';
import { ChatController } from './chat-controller';
import { createChatRoutes } from './chat-routes';
import { ChatService } from './chat-service';

export const createChatModule: ModuleFactory = (ctx): AppModule => {
  const controller = new ChatController(new ChatService(ctx));
  return {
    name: 'chat',
    router: createChatRoutes(controller),
    getHealth: () => controller.getHealth(),
  };
};
