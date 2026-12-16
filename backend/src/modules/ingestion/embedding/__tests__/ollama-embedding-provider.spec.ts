import { EmbeddingError } from '../embedding-provider';
import { OllamaEmbeddingProvider } from '../ollama-embedding-provider';

const vec = (n = 1024, v = 0.1): number[] => Array.from({ length: n }, () => v);
const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const make = (
  impl: (url: string, init: RequestInit) => Promise<Response>,
  baseUrl = 'http://h:1',
) =>
  new OllamaEmbeddingProvider({
    baseUrl,
    model: 'bge-m3',
    timeoutMs: 5000,
    fetchImpl: impl as unknown as typeof fetch,
  });

const codeOf = async (p: Promise<unknown>): Promise<EmbeddingError> => {
  try {
    await p;
  } catch (err) {
    return err as EmbeddingError;
  }
  throw new Error('expected rejection');
};

describe('OllamaEmbeddingProvider', () => {
  it('posts the batch to /api/embed and returns vectors in order', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const p = make(async (url, init) => {
      calls.push({ url, init });
      return json(200, { embeddings: [vec(1024, 0.1), vec(1024, 0.2)] });
    });
    const out = await p.embed(['a', 'b']);
    expect(out[0][0]).toBe(0.1);
    expect(out[1][0]).toBe(0.2);
    expect(calls[0].url).toBe('http://h:1/api/embed');
    expect(calls[0].init.method).toBe('POST');
    expect(JSON.parse(calls[0].init.body as string)).toEqual({
      model: 'bge-m3',
      input: ['a', 'b'],
    });
    expect(calls[0].init.headers).toMatchObject({ 'Content-Type': 'application/json' });
  });

  it('trims trailing slashes of the base URL', async () => {
    let seen = '';
    const p = make(async (url) => {
      seen = url;
      return json(200, { embeddings: [vec()] });
    }, 'http://h:1//');
    await p.embed(['a']);
    expect(seen).toBe('http://h:1/api/embed');
  });

  it('rejects a count mismatch with BAD_RESPONSE', async () => {
    const p = make(async () => json(200, { embeddings: [vec()] }));
    expect((await codeOf(p.embed(['a', 'b']))).code).toBe('BAD_RESPONSE');
  });

  it('rejects wrong dimensions without leaking text', async () => {
    const p = make(async () => json(200, { embeddings: [vec(768)] }));
    const err = await codeOf(p.embed(['secret text']));
    expect(err.code).toBe('DIMENSION_MISMATCH');
    expect(err.message).toContain('768');
    expect(err.message).toContain('1024');
    expect(err.message).not.toContain('secret');
    expect(err.systemic).toBe(true);
  });

  it('rejects non-finite values', async () => {
    const bad = vec();
    bad[3] = null as unknown as number;
    const p = make(async () => json(200, { embeddings: [bad] }));
    expect((await codeOf(p.embed(['a']))).code).toBe('BAD_RESPONSE');
  });

  it('maps 404 to MODEL_NOT_FOUND', async () => {
    const p = make(async () => json(404, { error: 'model "x" not found' }));
    const err = await codeOf(p.embed(['a']));
    expect(err).toMatchObject({ code: 'MODEL_NOT_FOUND', transient: false });
    expect(err.systemic).toBe(true);
  });

  it('maps a connection failure to UNAVAILABLE', async () => {
    const p = make(async () => {
      throw new TypeError('fetch failed');
    });
    const err = await codeOf(p.embed(['a']));
    expect(err).toMatchObject({ code: 'UNAVAILABLE', transient: false });
    expect(err.systemic).toBe(true);
  });

  it('maps an abort/timeout to a transient TIMEOUT', async () => {
    const p = make(async () => {
      throw new DOMException('timed out', 'TimeoutError');
    });
    expect(await codeOf(p.embed(['a']))).toMatchObject({ code: 'TIMEOUT', transient: true });
  });

  it('treats 500 and 429 as transient and other 4xx as permanent', async () => {
    for (const [status, transient] of [
      [500, true],
      [429, true],
      [400, false],
    ] as const) {
      const p = make(async () => json(status, {}));
      expect(await codeOf(p.embed(['a']))).toMatchObject({ code: 'HTTP_ERROR', transient });
    }
  });
});
