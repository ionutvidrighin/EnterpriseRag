/**
 * Story 2.3: deterministic, dependency-free text chunker.
 * Input is the normalised text of Story 2.2 (LF only, at most one blank line between blocks).
 * Every chunk is an exact slice of the input: content === text.slice(charStart, charEnd).
 */

export interface ChunkingOptions {
  /** Maximum chunk length in characters (UTF-16 code units of the JS string). */
  sizeChars: number;
  /** Maximum number of characters shared between consecutive chunks (unit-aligned, so often less). */
  overlapChars: number;
}

export interface TextChunk {
  index: number;
  content: string;
  charStart: number;
  charEnd: number;
  /** Approximation: ceil(chars / 4). Not a real tokenizer. */
  tokenCount: number;
  /** Nearest preceding heading, or null before the first heading. */
  sectionHint: string | null;
}

/** Bump the version when the algorithm changes so existing documents are re-chunked. */
const ALGORITHM_VERSION = 'v1';
const MAX_HINT_CHARS = 200;
const MAX_PLAIN_HEADING_CHARS = 80;
const MAX_TITLE_WORDS = 10;
const TITLE_SMALL_WORDS = new Set([
  'a',
  'an',
  'the',
  'of',
  'and',
  'or',
  'in',
  'on',
  'to',
  'for',
  'with',
]);

export const estimateTokens = (chars: number): number => Math.ceil(chars / 4);

export const chunkingFingerprint = (options: ChunkingOptions): string =>
  `${ALGORITHM_VERSION}:${options.sizeChars}:${options.overlapChars}`;

interface Unit {
  start: number;
  end: number;
  /** Heading text (cleaned) when the unit is a heading, else null. */
  heading: string | null;
}

const MARKDOWN_HEADING = /^#{1,6}[ \t]+(\S.*)$/;
const NUMBERED_HEADING = /^\d+(?:\.\d+)*\.?\s+\S/;

const cleanHint = (raw: string): string =>
  raw
    .replace(/^#{1,6}[ \t]+/, '')
    .trim()
    .slice(0, MAX_HINT_CHARS);

const isTitleCase = (line: string): boolean => {
  const words = line.split(/\s+/);
  if (words.length > MAX_TITLE_WORDS) return false;
  return words.every((w) => {
    if (TITLE_SMALL_WORDS.has(w.toLowerCase())) return true;
    const first = w.charAt(0);
    return first !== first.toLowerCase() || /^\d/.test(w);
  });
};

/** Conservative plain-text heading heuristic for a single-line paragraph (T4). */
const isPlainHeading = (line: string): boolean => {
  if (line.length > MAX_PLAIN_HEADING_CHARS || !/\p{L}/u.test(line)) return false;
  if (/[.,;]$/.test(line)) return false;
  const allCaps = line === line.toUpperCase() && line !== line.toLowerCase();
  return allCaps || NUMBERED_HEADING.test(line) || isTitleCase(line);
};

/** Splits [start, end) at the given boundary regex (whitespace separators dropped), keeping offsets. */
const splitBy = (text: string, start: number, end: number, sep: RegExp): [number, number][] => {
  const parts: [number, number][] = [];
  const piece = text.slice(start, end);
  const re = new RegExp(sep.source, 'g');
  let from = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(piece)) !== null) {
    if (m[0].length === 0) {
      re.lastIndex += 1;
      continue;
    }
    parts.push([start + from, start + m.index]);
    from = m.index + m[0].length;
  }
  parts.push([start + from, end]);
  return parts.filter(([s, e]) => e > s);
};

/** Cuts [start, end) into pieces of at most `size` characters without splitting surrogate pairs. */
const hardCut = (text: string, start: number, end: number, size: number): [number, number][] => {
  const parts: [number, number][] = [];
  let s = start;
  while (s < end) {
    let e = Math.min(s + size, end);
    if (e < end) {
      const code = text.charCodeAt(e - 1);
      if (code >= 0xd800 && code <= 0xdbff) e = e - 1 > s ? e - 1 : Math.min(s + 2, end);
    }
    parts.push([s, e]);
    s = e;
  }
  return parts;
};

/** Paragraph -> sentence -> word -> code-point fallback, so every unit is <= size. */
const toBodyUnits = (text: string, start: number, end: number, size: number): Unit[] => {
  if (end - start <= size) return [{ start, end, heading: null }];
  const out: Unit[] = [];
  for (const [ss, se] of splitBy(text, start, end, /(?<=[.!?])\s+/)) {
    if (se - ss <= size) {
      out.push({ start: ss, end: se, heading: null });
      continue;
    }
    for (const [ws, we] of splitBy(text, ss, se, /\s+/)) {
      if (we - ws <= size) out.push({ start: ws, end: we, heading: null });
      else
        for (const [cs, ce] of hardCut(text, ws, we, size))
          out.push({ start: cs, end: ce, heading: null });
    }
  }
  return out;
};

const trimRange = (text: string, start: number, end: number): [number, number] => {
  let s = start;
  let e = end;
  while (s < e && /\s/.test(text.charAt(s))) s += 1;
  while (e > s && /\s/.test(text.charAt(e - 1))) e -= 1;
  return [s, e];
};

const buildUnits = (text: string, size: number): Unit[] => {
  const units: Unit[] = [];
  for (const [rs, re] of splitBy(text, 0, text.length, /\n{2,}/)) {
    const [start, end] = trimRange(text, rs, re);
    if (end <= start) continue;
    const firstLineEnd = text.indexOf('\n', start);
    const lineEnd = firstLineEnd === -1 || firstLineEnd > end ? end : firstLineEnd;
    const firstLine = text.slice(start, lineEnd).trimEnd();
    const md = MARKDOWN_HEADING.exec(firstLine);
    if (md && firstLine.length <= size) {
      units.push({ start, end: start + firstLine.length, heading: cleanHint(firstLine) });
      const [bs, be] = trimRange(text, lineEnd, end);
      if (be > bs) units.push(...toBodyUnits(text, bs, be, size));
      continue;
    }
    if (lineEnd === end && end - start <= size && isPlainHeading(firstLine)) {
      units.push({ start, end, heading: cleanHint(firstLine) });
      continue;
    }
    units.push(...toBodyUnits(text, start, end, size));
  }
  return units;
};

/** Index of the last unit that fits in a chunk starting at `first` (always >= first). */
const lastFitting = (units: Unit[], first: number, size: number): number => {
  let j = first;
  while (j + 1 < units.length && units[j + 1].end - units[first].start <= size) j += 1;
  return j;
};

export const chunkText = (text: string, options: ChunkingOptions): TextChunk[] => {
  const size = Math.max(1, Math.floor(options.sizeChars));
  const overlap = Math.max(0, Math.floor(options.overlapChars));
  const units = buildUnits(text, size);
  if (units.length === 0) return [];

  // Running heading at each unit (a heading unit carries its own text).
  const hints: (string | null)[] = [];
  let current: string | null = null;
  for (const u of units) {
    if (u.heading !== null) current = u.heading;
    hints.push(current);
  }

  const chunks: TextChunk[] = [];
  let first = 0;
  let prevLast = -1;
  while (first < units.length) {
    let last = lastFitting(units, first, size);
    // A heading never ends a chunk when text follows it: it moves to the next chunk.
    while (last > first && last + 1 < units.length && units[last].heading !== null) last -= 1;
    const start = units[first].start;
    const end = units[last].end;
    const content = text.slice(start, end);
    chunks.push({
      index: chunks.length,
      content,
      charStart: start,
      charEnd: end,
      tokenCount: estimateTokens(content.length),
      sectionHint: hints[first],
    });
    if (last === units.length - 1) break;
    prevLast = last;
    // Next chunk: first unit starting at or after (end - overlap), always past this chunk's first unit.
    let next = first + 1;
    while (next <= last && units[next].start < end - overlap) next += 1;
    // Progress guard: the next chunk must reach beyond the unit this chunk ended with.
    if (next <= last && lastFitting(units, next, size) <= prevLast) next = last + 1;
    first = next;
  }
  return chunks;
};
