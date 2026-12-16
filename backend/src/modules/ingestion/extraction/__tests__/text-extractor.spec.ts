import { classifyParserError, extractText } from '../text-extractor';
import { buildMinimalDocx, buildMinimalPdf } from './fixtures';

const reasonOf = async (ext: string, buf: Buffer): Promise<string> => {
  try {
    await extractText(ext, buf);
  } catch (err) {
    return (err as { reason: string }).reason;
  }
  return 'NO_ERROR';
};

describe('extractText', () => {
  it('decodes UTF-8 text and normalises CRLF', async () => {
    expect(await extractText('txt', Buffer.from('héllo\r\nwörld\r\n'))).toBe('héllo\nwörld');
  });

  it('strips a UTF-8 BOM', async () => {
    expect(await extractText('txt', Buffer.from('\uFEFFhi'))).toBe('hi');
  });

  it('decodes UTF-16LE with a BOM', async () => {
    const buf = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('héllo', 'utf16le')]);
    expect(await extractText('txt', buf)).toBe('héllo');
  });

  it('keeps Markdown as-is', async () => {
    expect(await extractText('md', Buffer.from('# Title\n\n- item\n'))).toBe('# Title\n\n- item');
  });

  it('extracts DOCX text', async () => {
    const text = await extractText('docx', buildMinimalDocx(['First paragraph', 'Second one']));
    expect(text).toContain('First paragraph');
    expect(text).toContain('Second one');
  });

  it('extracts PDF text', async () => {
    const text = await extractText('pdf', buildMinimalPdf('Hello PDF world'));
    expect(text).toContain('Hello PDF world');
    expect(text).not.toMatch(/-- \d+ of \d+ --/);
  });

  it('classifies corrupt PDF and DOCX as CORRUPT', async () => {
    const junk = Buffer.from('this is definitely not a document, just junk bytes');
    expect(await reasonOf('pdf', junk)).toBe('CORRUPT');
    expect(await reasonOf('docx', junk)).toBe('CORRUPT');
  });

  it('classifies blank text and a text-less PDF page as EMPTY_TEXT', async () => {
    expect(await reasonOf('txt', Buffer.from(' \n\r\n '))).toBe('EMPTY_TEXT');
    expect(await reasonOf('pdf', buildMinimalPdf(''))).toBe('EMPTY_TEXT');
  });

  it('never leaks the raw parser message', async () => {
    try {
      await extractText('docx', Buffer.from('junk'));
      throw new Error('expected failure');
    } catch (err) {
      expect((err as Error).message).not.toMatch(/zip|jszip/i);
    }
  });
});

describe('classifyParserError', () => {
  it('maps password errors to ENCRYPTED', () => {
    const e = new Error('No password given');
    e.name = 'PasswordException';
    expect(classifyParserError(e)).toBe('ENCRYPTED');
    expect(classifyParserError(new Error('file is encrypted'))).toBe('ENCRYPTED');
  });

  it('maps format errors to CORRUPT', () => {
    const e = new Error('Invalid PDF structure.');
    e.name = 'InvalidPDFException';
    expect(classifyParserError(e)).toBe('CORRUPT');
    expect(classifyParserError(new Error("Can't find end of central directory"))).toBe('CORRUPT');
  });

  it('maps anything else to EXTRACTION_FAILED', () => {
    expect(classifyParserError(new Error('boom'))).toBe('EXTRACTION_FAILED');
    expect(classifyParserError('weird')).toBe('EXTRACTION_FAILED');
  });
});
