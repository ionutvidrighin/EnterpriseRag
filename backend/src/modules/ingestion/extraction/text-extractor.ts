import mammoth from 'mammoth';
import { PDFParse } from 'pdf-parse';
import type { ExtractionFailureReason } from '@enterprise-rag/shared';
import { normalizeText } from './normalize-text';

export class ExtractionError extends Error {
  constructor(
    readonly reason: ExtractionFailureReason,
    message: string,
  ) {
    super(message);
    this.name = 'ExtractionError';
  }
}

export const GENERIC_MESSAGES: Record<ExtractionFailureReason, string> = {
  CORRUPT: 'The file is corrupt or not a valid document',
  ENCRYPTED: 'The file is password-protected or encrypted',
  EMPTY_TEXT: 'No extractable text (blank or scanned document; OCR is not supported)',
  FILE_TOO_LARGE: 'The file exceeds the configured size limit',
  UNREADABLE: 'The file could not be read',
  EXTRACTION_FAILED: 'Text extraction failed',
  PERSISTENCE_FAILED: 'The extracted text could not be stored in the database',
  CHUNKING_FAILED:
    'The extracted text could not be split into chunks or the chunks could not be stored',
};

/** Maps an arbitrary parser error to a failure reason. Never exposes the raw message. */
export const classifyParserError = (err: unknown): ExtractionFailureReason => {
  if (err instanceof ExtractionError) return err.reason;
  const name = err instanceof Error ? err.name : '';
  const message = err instanceof Error ? err.message : String(err);
  if (/password|encrypt/i.test(name) || /password|encrypt/i.test(message)) return 'ENCRYPTED';
  if (
    /InvalidPDF|FormatError|MissingPDF/i.test(name) ||
    /invalid pdf|not a valid|zip file|end of central directory|corrupt|bad (zip|xref)|unexpected end|xml/i.test(
      message,
    )
  ) {
    return 'CORRUPT';
  }
  return 'EXTRACTION_FAILED';
};

const decodePlain = (buffer: Buffer): string =>
  buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe
    ? buffer.subarray(2).toString('utf16le')
    : buffer.toString('utf8');

const extractPdf = async (buffer: Buffer): Promise<string> => {
  const parser = new PDFParse({ data: new Uint8Array(buffer) });
  try {
    const result = await parser.getText({ pageJoiner: '\n\n' });
    return result.text;
  } finally {
    await parser.destroy().catch(() => undefined);
  }
};

const extractDocx = async (buffer: Buffer): Promise<string> =>
  (await mammoth.extractRawText({ buffer })).value;

export const extractText = async (extension: string, buffer: Buffer): Promise<string> => {
  let raw: string;
  try {
    switch (extension) {
      case 'pdf':
        raw = await extractPdf(buffer);
        break;
      case 'docx':
        raw = await extractDocx(buffer);
        break;
      case 'txt':
      case 'md':
        raw = decodePlain(buffer);
        break;
      default:
        throw new ExtractionError('EXTRACTION_FAILED', GENERIC_MESSAGES.EXTRACTION_FAILED);
    }
  } catch (err) {
    const reason = classifyParserError(err);
    throw new ExtractionError(reason, GENERIC_MESSAGES[reason]);
  }
  const text = normalizeText(raw);
  if (text === '') throw new ExtractionError('EMPTY_TEXT', GENERIC_MESSAGES.EMPTY_TEXT);
  return text;
};
