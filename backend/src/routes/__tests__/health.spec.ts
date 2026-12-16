import { Router } from 'express';
import request from 'supertest';
import { app, createApp } from '../../app';
import type { AppModule } from '../../modules';

describe('GET /api/health', () => {
  it('returns ok with ingestion and chat module status', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      status: 'ok',
      modules: { ingestion: { status: 'ok' }, chat: { status: 'ok' } },
    });
  });

  it('registers a stub module without touching other modules (AC 7)', async () => {
    const router = Router();
    router.get('/stub-ping', (_req, res) => {
      res.json({ pong: true });
    });
    const stub: AppModule = { name: 'stub', router, getHealth: () => ({ status: 'ok' }) };
    const stubApp = createApp({ modules: [stub] });

    const ping = await request(stubApp).get('/api/stub-ping');
    expect(ping.status).toBe(200);
    expect(ping.body).toEqual({ pong: true });

    const health = await request(stubApp).get('/api/health');
    expect(health.body).toEqual({ status: 'ok', modules: { stub: { status: 'ok' } } });
  });

  it('reports degraded overall when a module is degraded', async () => {
    const stub: AppModule = {
      name: 'stub',
      router: Router(),
      getHealth: () => ({ status: 'degraded' }),
    };
    const res = await request(createApp({ modules: [stub] })).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('degraded');
  });
});
