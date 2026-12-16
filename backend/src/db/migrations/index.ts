import type { MigrationInterface } from 'typeorm';
import { InitialSchema1765900000000 } from './1765900000000-initial-schema';
import { LocalFolderIngestion1766000000000 } from './1766000000000-local-folder-ingestion';
import { DocumentChunkMetadata1766100000000 } from './1766100000000-document-chunk-metadata';

/** Explicit registry (works under tsx and from compiled dist). Append new migrations; never edit applied ones. */
export const migrations: (new () => MigrationInterface)[] = [
  InitialSchema1765900000000,
  LocalFolderIngestion1766000000000,
  DocumentChunkMetadata1766100000000,
];
