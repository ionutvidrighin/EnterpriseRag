import type { SkippedFile, SourceDescriptor, SourceFile } from '@enterprise-rag/shared';

export const SUPPORTED_EXTENSIONS = ['pdf', 'docx', 'txt', 'md'] as const;

export type SourceErrorCode = 'SOURCE_NOT_FOUND' | 'SOURCE_UNAVAILABLE';

export class SourceError extends Error {
  constructor(
    readonly code: SourceErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'SourceError';
  }
}

export type SourceFileErrorCode = 'FILE_NOT_FOUND' | 'FILE_UNREADABLE' | 'FILE_TOO_LARGE';

/** A problem with one file of a source (as opposed to the source itself). */
export class SourceFileError extends Error {
  constructor(
    readonly code: SourceFileErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'SourceFileError';
  }
}

export interface DocumentSource {
  listSources(): Promise<SourceDescriptor[]>;
  listFiles(sourceId: string): Promise<{ files: SourceFile[]; skipped: SkippedFile[] }>;
  /** Reads one file; rejects with SourceFileError. `maxBytes` is enforced before reading. */
  readFile(sourceId: string, fileId: string, maxBytes?: number): Promise<Buffer>;
}
