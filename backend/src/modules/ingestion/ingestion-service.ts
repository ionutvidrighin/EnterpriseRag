import { createHash, randomUUID } from 'node:crypto';
import type {
  ExtractedDocument,
  ExtractionFailureReason,
  ExtractionItem,
  IngestionRunRequest,
  IngestionRunSummary,
  ModuleHealth,
  SkippedFile,
  SourceDescriptor,
  SourceFile,
  SourceFilesResponse,
} from '@enterprise-rag/shared';
import type { ModuleContext } from '../module';
import { ExtractionError, GENERIC_MESSAGES, extractText } from './extraction/text-extractor';
import { SourceFileError, type DocumentSource } from './sources/document-source';
import type { IngestionStore, RunResult } from './persistence/ingestion-store';
import { LocalFolderSource } from './sources/local-folder-source';

const PREVIEW_CHARS = 200;

const FILE_ERROR_REASON: Record<SourceFileError['code'], ExtractionFailureReason> = {
  FILE_NOT_FOUND: 'UNREADABLE',
  FILE_UNREADABLE: 'UNREADABLE',
  FILE_TOO_LARGE: 'FILE_TOO_LARGE',
};

export interface ExtractAllResult {
  summary: IngestionRunSummary;
  /** Full text of every extracted document, for in-process consumers (chunking). */
  documents: ExtractedDocument[];
}

export class IngestionService {
  private readonly source: DocumentSource;

  constructor(
    private readonly ctx: ModuleContext,
    source?: DocumentSource,
    private readonly store?: IngestionStore,
  ) {
    this.source = source ?? new LocalFolderSource(ctx.config.documentsDir);
  }

  getHealth(): ModuleHealth {
    return { status: this.ctx.config ? 'ok' : 'degraded' };
  }

  async listSourceFiles(): Promise<SourceFilesResponse> {
    const [source] = await this.source.listSources();
    const { files, skipped } = await this.source.listFiles(source.id);
    return { source, files, skipped };
  }

  /**
   * Fetches and extracts every listed file sequentially; one failing file never stops the run.
   * With a store, each extracted file is upserted into PostgreSQL and the run is recorded in ingestion_runs.
   */
  async extractAll(): Promise<ExtractAllResult> {
    const startedAt = new Date();
    const [source] = await this.source.listSources();
    const { files, skipped } = await this.source.listFiles(source.id);
    const store = this.store;
    const sourceDbId = store ? await store.ensureSource() : undefined;
    const runId = store && sourceDbId ? await store.startRun(sourceDbId, startedAt) : randomUUID();
    try {
      return await this.processFiles(
        { store, sourceDbId, runId, startedAt },
        source,
        files,
        skipped,
      );
    } catch (err) {
      if (store) {
        // Never leave a run stuck in 'running' on an unexpected error.
        await store
          .finishRun(runId, {
            completedAt: new Date(),
            status: 'failed',
            totalDocuments: 0,
            processedDocuments: 0,
            errorCount: 0,
            log: {
              items: [],
              skippedCount: skipped.length,
              deactivatedDocuments: 0,
              note: 'Run aborted',
            },
          })
          .catch(() => undefined);
      }
      throw err;
    }
  }

  private async processFiles(
    run: { store?: IngestionStore; sourceDbId?: string; runId: string; startedAt: Date },
    source: SourceDescriptor,
    files: SourceFile[],
    skipped: SkippedFile[],
  ): Promise<ExtractAllResult> {
    const { store, sourceDbId, runId, startedAt } = run;
    const maxBytes = this.ctx.config.maxFileSizeBytes;
    const items: ExtractionItem[] = [];
    const documents: ExtractedDocument[] = [];

    for (const file of files) {
      const base = { id: file.id, relativePath: file.relativePath, extension: file.extension };
      let stage: 'extract' | 'persist' = 'extract';
      try {
        if (file.size > maxBytes) throw new SourceFileError('FILE_TOO_LARGE', 'too large');
        const buffer = await this.source.readFile(source.id, file.id, maxBytes);
        const text = await extractText(file.extension, buffer);
        let status: ExtractionItem['status'] = 'extracted';
        if (store && sourceDbId) {
          stage = 'persist';
          status = await store.upsertDocument(sourceDbId, {
            sourceDocumentId: file.id,
            title: file.name,
            path: file.relativePath,
            fileType: file.extension,
            sizeBytes: file.size,
            lastModifiedAtSource: new Date(file.modifiedAt),
            lastIngestedAt: new Date(),
            contentText: text,
            contentHash: createHash('sha256').update(text, 'utf8').digest('hex'),
          });
        }
        documents.push({
          id: file.id,
          name: file.name,
          relativePath: file.relativePath,
          extension: file.extension,
          size: file.size,
          modifiedAt: file.modifiedAt,
          text,
        });
        items.push({ ...base, status, charCount: text.length });
      } catch (err) {
        const reason: ExtractionFailureReason =
          stage === 'persist'
            ? 'PERSISTENCE_FAILED'
            : err instanceof ExtractionError
              ? err.reason
              : err instanceof SourceFileError
                ? FILE_ERROR_REASON[err.code]
                : 'EXTRACTION_FAILED';
        items.push({
          ...base,
          status: 'failed',
          failureReason: reason,
          message: GENERIC_MESSAGES[reason],
        });
      }
    }

    let deactivatedDocuments = 0;
    let note: string | undefined;
    if (store && sourceDbId) {
      try {
        deactivatedDocuments = await store.deactivateMissing(
          sourceDbId,
          files.map((f) => f.id),
        );
      } catch {
        note = 'Marking missing documents inactive failed';
      }
    }

    const errorCount = items.filter((i) => i.status === 'failed').length;
    const processedDocuments = items.length - errorCount;
    const status: RunResult['status'] =
      errorCount === 0 ? 'succeeded' : processedDocuments === 0 ? 'failed' : 'partial';
    const finalStatus = status === 'succeeded' && note ? 'partial' : status;
    const completedAt = new Date();
    if (store) {
      await store.finishRun(runId, {
        completedAt,
        status: finalStatus,
        totalDocuments: items.length,
        processedDocuments,
        errorCount,
        log: {
          items,
          skippedCount: skipped.length,
          deactivatedDocuments,
          ...(note ? { note } : {}),
        },
      });
    }
    const summary: IngestionRunSummary = {
      id: runId,
      persisted: store !== undefined,
      source,
      mode: 'full',
      status: finalStatus,
      startedAt: startedAt.toISOString(),
      completedAt: completedAt.toISOString(),
      totalDocuments: items.length,
      processedDocuments,
      errorCount,
      deactivatedDocuments,
      items,
      skipped,
    };
    return { summary, documents };
  }

  /** Runs a full extraction and shapes the response: preview only, text only on request. */
  async runIngestion(request: IngestionRunRequest = {}): Promise<IngestionRunSummary> {
    const { summary, documents } = await this.extractAll();
    const textById = new Map(documents.map((d) => [d.id, d.text]));
    const items = summary.items.map((item) => {
      const text = textById.get(item.id);
      if (text === undefined) return item;
      return {
        ...item,
        preview: text.slice(0, PREVIEW_CHARS),
        ...(request.includeText === true ? { text } : {}),
      };
    });
    return { ...summary, items };
  }
}
