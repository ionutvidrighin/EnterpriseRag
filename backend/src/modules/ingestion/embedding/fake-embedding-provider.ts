import { createHash } from 'node:crypto';
import {
  EMBEDDING_DIMENSION,
  EmbeddingError,
  type EmbeddingErrorCode,
  type EmbeddingProvider,
} from './embedding-provider';

export interface ScriptedFailure {
  code: EmbeddingErrorCode;
  transient?: boolean;
}

/**
 * Deterministic, NON-semantic provider for tests and plumbing demos (EMBEDDING_PROVIDER=fake only).
 * `failures[n]` makes the (n+1)-th embed() call throw (0-based call index).
 */
export class FakeEmbeddingProvider implements EmbeddingProvider {
  readonly name = 'fake';
  readonly model = 'fake-sha256-1024';
  readonly dimension = EMBEDDING_DIMENSION;
  calls: string[][] = [];

  constructor(private readonly failures: Record<number, ScriptedFailure> = {}) {}

  async embed(texts: string[]): Promise<number[][]> {
    const callIndex = this.calls.length;
    this.calls.push(texts);
    const failure = this.failures[callIndex];
    if (failure) throw new EmbeddingError(failure.code, failure.transient ?? false);
    return texts.map((t) => this.vectorFor(t));
  }

  private vectorFor(text: string): number[] {
    const values: number[] = [];
    let counter = 0;
    while (values.length < this.dimension) {
      const digest = createHash('sha256').update(`${counter}|${text}`, 'utf8').digest();
      for (let i = 0; i + 4 <= digest.length && values.length < this.dimension; i += 4) {
        values.push(digest.readUInt32BE(i) / 0xffffffff - 0.5);
      }
      counter += 1;
    }
    const norm = Math.sqrt(values.reduce((sum, v) => sum + v * v, 0));
    return values.map((v) => v / norm);
  }
}
