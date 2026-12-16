import request from 'supertest';
import { createApp } from '../../../app';
import { loadConfig } from '../../../config';
import { ChatService, type AnswerGenerator } from '../chat-service';

const app = createApp({ config: loadConfig({}) });

const expectError = (body: unknown, code: string): void => {
  expect(body).toEqual({
    error: { code, message: expect.any(String), details: expect.anything() },
  });
};

describe('POST /api/chat', () => {
  it('returns 200 with the canned ChatResponse', async () => {
    const res = await request(app).post('/api/chat').send({ query: 'What is the policy?' });
    expect(res.status).toBe(200);
    expect(typeof res.body.answer).toBe('string');
    expect(Array.isArray(res.body.citations)).toBe(true);
    expect(res.body.citations[0]).toMatchObject({ documentTitle: 'Placeholder document', rank: 1 });
    expect(typeof res.body.meta.latencyMs).toBe('number');
    expect(res.body.meta.resultStatus).toBe('answered');
  });

  it('returns 400 when query is missing', async () => {
    const res = await request(app).post('/api/chat').send({});
    expect(res.status).toBe(400);
    expectError(res.body, 'INVALID_REQUEST');
  });

  it.each([['   '], [''], [42], [null], ['x'.repeat(2001)]])(
    'returns 400 for invalid query %p',
    async (q) => {
      const res = await request(app).post('/api/chat').send({ query: q });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('INVALID_REQUEST');
    },
  );

  it('returns 400 for malformed JSON', async () => {
    const res = await request(app)
      .post('/api/chat')
      .set('Content-Type', 'application/json')
      .send('{"query": ');
    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: { code: 'INVALID_REQUEST', message: 'Malformed JSON body' },
    });
  });

  it('returns 415 for a non-JSON content type', async () => {
    const res = await request(app)
      .post('/api/chat')
      .set('Content-Type', 'text/plain')
      .send('hello');
    expect(res.status).toBe(415);
    expect(res.body.error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
  });
});

describe('ChatService.answer', () => {
  it('uses an injected generator and measures latency (pluggable seam)', async () => {
    const generate: AnswerGenerator = jest.fn().mockResolvedValue({
      answer: 'custom',
      citations: [],
      resultStatus: 'no_context',
    });
    const service = new ChatService({ config: loadConfig({}) }, generate);
    const res = await service.answer({ query: 'q' });
    expect(generate).toHaveBeenCalledWith({ query: 'q' });
    expect(res.answer).toBe('custom');
    expect(res.meta.resultStatus).toBe('no_context');
    expect(res.meta.latencyMs).toBeGreaterThanOrEqual(0);
  });
});
