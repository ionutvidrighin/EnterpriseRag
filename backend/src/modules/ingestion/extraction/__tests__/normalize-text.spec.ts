import { normalizeText } from '../normalize-text';

describe('normalizeText', () => {
  it('strips a BOM and converts CRLF/CR to LF', () => {
    expect(normalizeText('\uFEFFa\r\nb\rc')).toBe('a\nb\nc');
  });

  it('removes control characters but keeps newline and tab', () => {
    expect(normalizeText('a\u0000b\u0007c\td\ne\u007F')).toBe('abc\td\ne');
  });

  it('trims trailing whitespace per line and collapses blank lines', () => {
    expect(normalizeText('a  \t\nb\n\n\n\n\nc  ')).toBe('a\nb\n\nc');
  });

  it('trims the whole text and is idempotent', () => {
    const once = normalizeText('\n\n  x \r\n\r\n\r\n\r\ny\n\n');
    expect(once).toBe('x\n\ny');
    expect(normalizeText(once)).toBe(once);
  });

  it('returns an empty string for whitespace-only input', () => {
    expect(normalizeText(' \n\t\r\n ')).toBe('');
  });
});
