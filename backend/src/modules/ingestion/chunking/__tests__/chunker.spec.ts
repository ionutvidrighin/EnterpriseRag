import { chunkText, chunkingFingerprint, estimateTokens, type ChunkingOptions } from '../chunker';

const opts = (sizeChars: number, overlapChars = 0): ChunkingOptions => ({
  sizeChars,
  overlapChars,
});

const words = (n: number, w = 'lorem'): string => Array.from({ length: n }, () => w).join(' ');
const sentences = (n: number): string =>
  Array.from({ length: n }, (_, i) => `This is sentence number ${i} of the sample.`).join(' ');
const paragraphs = (n: number): string =>
  Array.from({ length: n }, (_, i) => `Paragraph ${i} ${words(20)}.`).join('\n\n');

const checkInvariants = (text: string, size: number): ReturnType<typeof chunkText> => {
  const chunks = chunkText(text, opts(size, 0));
  assertInvariants(text, chunks, size);
  return chunks;
};

const assertInvariants = (
  text: string,
  chunks: ReturnType<typeof chunkText>,
  size: number,
): void => {
  const covered = new Array<boolean>(text.length).fill(false);
  let prevStart = -1;
  chunks.forEach((c, i) => {
    expect(c.index).toBe(i);
    expect(c.content).toBe(text.slice(c.charStart, c.charEnd));
    expect(c.content.length).toBeLessThanOrEqual(size);
    expect(c.content.trim()).not.toBe('');
    expect(c.charStart).toBeGreaterThan(prevStart);
    prevStart = c.charStart;
    expect(c.tokenCount).toBe(Math.ceil(c.content.length / 4));
    for (let k = c.charStart; k < c.charEnd; k += 1) covered[k] = true;
  });
  for (let k = 0; k < text.length; k += 1) {
    if (/\S/.test(text.charAt(k))) expect(covered[k]).toBe(true);
  }
};

describe('chunkText basics', () => {
  it('returns [] for empty or whitespace text', () => {
    expect(chunkText('', opts(500))).toEqual([]);
    expect(chunkText(' \n\n  \n', opts(500))).toEqual([]);
  });

  it('returns one chunk for tiny text', () => {
    const chunks = chunkText('Hello world', opts(500, 50));
    expect(chunks).toEqual([
      {
        index: 0,
        content: 'Hello world',
        charStart: 0,
        charEnd: 11,
        tokenCount: 3,
        sectionHint: null,
      },
    ]);
  });

  it('packs whole paragraphs and keeps the original blank lines inside a chunk', () => {
    const text = paragraphs(10);
    const chunks = checkInvariants(text, 500);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(c.content.startsWith('Paragraph')).toBe(true);
    expect(chunks.some((c) => c.content.includes('\n\n'))).toBe(true);
  });

  it('splits one long paragraph on sentences', () => {
    const text = sentences(60);
    const chunks = checkInvariants(text, 300);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(c.content.endsWith('.')).toBe(true);
  });

  it('splits a long sentence on words, never mid-word', () => {
    const text = words(400, 'abcdefghij');
    const chunks = checkInvariants(text, 200);
    for (const c of chunks)
      expect(c.content.split(' ').every((w) => w === 'abcdefghij')).toBe(true);
  });

  it('hard-cuts a single token longer than the size', () => {
    const text = 'x'.repeat(10000);
    const chunks = checkInvariants(text, 1000);
    expect(chunks).toHaveLength(10);
  });

  it('handles CJK text without spaces', () => {
    const text = '漢字'.repeat(2000);
    const chunks = checkInvariants(text, 500);
    expect(chunks.length).toBe(8);
  });

  it('never splits surrogate pairs', () => {
    const text = '😀'.repeat(1001);
    const chunks = checkInvariants(text, 201);
    for (const c of chunks) {
      expect(c.content).not.toMatch(
        /(?:[\uD800-\uDBFF](?![\uDC00-\uDFFF]))|(?:(?<![\uD800-\uDBFF])[\uDC00-\uDFFF])/,
      );
    }
  });

  it('handles accented text and LF-only line endings', () => {
    const text = 'Écoute ça très bien.\nÀ la maison.\n\nDéjà vu à Zürich. '.repeat(30).trim();
    checkInvariants(text, 250);
  });
});

describe('chunkText overlap and configuration', () => {
  const text = sentences(120);

  it('shares at most overlapChars, starting at a word boundary', () => {
    const chunks = chunkText(text, opts(400, 100));
    assertInvariants(text, chunks, 400);
    let shared = 0;
    for (let i = 1; i < chunks.length; i += 1) {
      const overlap = chunks[i - 1].charEnd - chunks[i].charStart;
      expect(overlap).toBeLessThanOrEqual(100);
      if (overlap > 0) shared += 1;
      expect(chunks[i].charStart).toBeGreaterThan(chunks[i - 1].charStart);
      expect(chunks[i].charEnd).toBeGreaterThan(chunks[i - 1].charEnd);
      expect(text.charAt(chunks[i].charStart - 1)).toMatch(/\s/);
    }
    expect(shared).toBeGreaterThan(0);
  });

  it('has no shared text and no gaps beyond whitespace with overlap 0', () => {
    const chunks = chunkText(text, opts(400, 0));
    for (let i = 1; i < chunks.length; i += 1) {
      expect(chunks[i].charStart).toBeGreaterThanOrEqual(chunks[i - 1].charEnd);
      expect(text.slice(chunks[i - 1].charEnd, chunks[i].charStart).trim()).toBe('');
    }
  });

  it('terminates when the overlap is near half the size', () => {
    const chunks = chunkText(text, opts(400, 200));
    assertInvariants(text, chunks, 400);
    expect(chunks.length).toBeGreaterThan(1);
  });

  it('smaller size gives more chunks; larger overlap gives more total characters', () => {
    expect(chunkText(text, opts(300)).length).toBeGreaterThan(chunkText(text, opts(900)).length);
    const total = (o: ChunkingOptions) =>
      chunkText(text, o).reduce((n, c) => n + c.content.length, 0);
    expect(total(opts(500, 200))).toBeGreaterThan(total(opts(500, 0)));
  });

  it('keeps every chunk within the size on a large synthetic text', () => {
    const big = paragraphs(2000);
    const chunks = chunkText(big, opts(1500, 200));
    assertInvariants(big, chunks, 1500);
  });
});

describe('chunkText section hints', () => {
  const doc = [
    'Intro text before any heading.',
    '# Alpha',
    `Alpha body. ${sentences(30)}`,
    '## Beta section',
    `Beta body. ${sentences(30)}`,
  ].join('\n\n');

  it('is null before the first heading and carries headings forward', () => {
    const chunks = chunkText(doc, opts(400, 0));
    assertInvariants(doc, chunks, 400);
    expect(chunks[0].sectionHint).toBeNull();
    const hints = chunks.map((c) => c.sectionHint);
    expect(hints).toContain('Alpha');
    expect(hints).toContain('Beta section');
    expect(hints[hints.length - 1]).toBe('Beta section');
    expect(hints.indexOf('Alpha')).toBeLessThan(hints.indexOf('Beta section'));
  });

  it('never ends a non-final chunk on a heading', () => {
    for (let size = 200; size <= 700; size += 37) {
      const chunks = chunkText(doc, opts(size, 0));
      chunks.slice(0, -1).forEach((c) => {
        const lastLine = c.content.split('\n').pop() ?? '';
        expect(lastLine.startsWith('#')).toBe(false);
      });
    }
  });

  it('splits a Markdown heading glued to its body', () => {
    const chunks = chunkText('# Title\nBody text here.', opts(500));
    expect(chunks).toHaveLength(1);
    expect(chunks[0].sectionHint).toBe('Title');
  });

  it('detects ALL CAPS and numbered plain-text headings', () => {
    const body = (s: string) => `${s}\n\n${sentences(15)}`;
    const caps = chunkText(body('INTRODUCTION'), opts(300));
    expect(caps[0].sectionHint).toBe('INTRODUCTION');
    const numbered = chunkText(`Some lead-in text.\n\n${body('2.3 Data Models')}`, opts(300));
    expect(numbered[0].sectionHint).toBeNull();
    expect(numbered.some((c) => c.sectionHint === '2.3 Data Models')).toBe(true);
  });

  it('does not treat a short sentence ending with a period as a heading', () => {
    const chunks = chunkText(`This Is Short.\n\n${sentences(15)}`, opts(300));
    expect(chunks.every((c) => c.sectionHint === null)).toBe(true);
  });

  it('caps the hint at 200 characters', () => {
    const long = `# ${'H'.repeat(300)}\n\nbody`;
    const [first] = chunkText(long, opts(1000));
    expect(first.sectionHint).toHaveLength(200);
  });
});

describe('chunkText determinism and helpers', () => {
  it('returns identical output on repeated runs and on a copy of the string', () => {
    const text = `# Head\n\n${paragraphs(50)}`;
    const a = chunkText(text, opts(600, 100));
    const b = chunkText(text, opts(600, 100));
    const c = chunkText(` ${text}`.slice(1), opts(600, 100));
    expect(b).toEqual(a);
    expect(c).toEqual(a);
  });

  it('estimates tokens as ceil(chars / 4)', () => {
    expect(estimateTokens(0)).toBe(0);
    expect(estimateTokens(1)).toBe(1);
    expect(estimateTokens(9)).toBe(3);
  });

  it('fingerprint changes with the options', () => {
    expect(chunkingFingerprint(opts(1500, 200))).toBe('v1:1500:200');
    expect(chunkingFingerprint(opts(1000, 200))).not.toBe(chunkingFingerprint(opts(1500, 200)));
    expect(chunkingFingerprint(opts(1500, 100))).not.toBe(chunkingFingerprint(opts(1500, 200)));
  });
});
