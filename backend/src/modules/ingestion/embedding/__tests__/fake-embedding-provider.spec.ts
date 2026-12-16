import { FakeEmbeddingProvider } from '../fake-embedding-provider';

describe('FakeEmbeddingProvider', () => {
  it('is deterministic, 1024-dimensional and unit length', async () => {
    const p = new FakeEmbeddingProvider();
    const [a1] = await p.embed(['hello']);
    const [a2] = await new FakeEmbeddingProvider().embed(['hello']);
    expect(a1).toHaveLength(1024);
    expect(a1).toEqual(a2);
    expect(Math.sqrt(a1.reduce((s, v) => s + v * v, 0))).toBeCloseTo(1, 6);
    expect(p).toMatchObject({ name: 'fake', model: 'fake-sha256-1024', dimension: 1024 });
  });

  it('gives different texts different vectors', async () => {
    const [[a], [b]] = [
      await new FakeEmbeddingProvider().embed(['x']),
      await new FakeEmbeddingProvider().embed(['y']),
    ];
    expect(a).not.toEqual(b);
  });

  it('fails on scripted calls only', async () => {
    const p = new FakeEmbeddingProvider({ 1: { code: 'TIMEOUT', transient: true } });
    await expect(p.embed(['a'])).resolves.toHaveLength(1);
    await expect(p.embed(['a'])).rejects.toMatchObject({ code: 'TIMEOUT', transient: true });
    await expect(p.embed(['a'])).resolves.toHaveLength(1);
  });
});
