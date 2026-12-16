import { createHash, randomUUID } from 'node:crypto';
import type {
  EmbeddingRunInfo,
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
import { embedDocumentChunks } from './embedding/embed-document-chunks';
import {
  EMBEDDING_DIMENSION,
  EMBEDDING_GENERIC_MESSAGES,
  EmbeddingError,
  type EmbeddingProvider,
} from './embedding/embedding-provider';
import { chunkText, chunkingFingerprint } from './chunking/chunker';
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
    private readonly embedder?: EmbeddingProvider,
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
              totalChunks: 0,
              chunkedDocuments: 0,
              embeddedChunks: 0,
              skippedChunks: 0,
              failedChunks: 0,
              embedding: this.embeddingInfo('disabled'),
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
    const chunking = {
      sizeChars: this.ctx.config.chunkSizeChars,
      overlapChars: this.ctx.config.chunkOverlapChars,
    };
    const fingerprint = chunkingFingerprint(chunking);
    const embedder = store && sourceDbId ? this.embedder : undefined;
    let embeddingStopped: EmbeddingError | undefined;

    let embeddedChunks = 0;
    let skippedChunks = 0;
    let failedChunks = 0;

    for (const file of files) {
      const base = { id: file.id, relativePath: file.relativePath, extension: file.extension };
      let stage: 'extract' | 'persist' | 'chunk' = 'extract';
      try {
        if (file.size > maxBytes) throw new SourceFileError('FILE_TOO_LARGE', 'too large');
        const buffer = await this.source.readFile(source.id, file.id, maxBytes);
        const text = await extractText(file.extension, buffer);
        const contentHash = createHash('sha256').update(text, 'utf8').digest('hex');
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
            contentHash,
          });
        }
        stage = 'chunk';
        const chunks = chunkText(text, chunking);
        let chunkStatus: ExtractionItem['chunkStatus'];
        if (store && sourceDbId) {
          const chunkedHash = createHash('sha256')
            .update(`${contentHash}|${fingerprint}`, 'utf8')
            .digest('hex');
          if (await store.needsChunking(sourceDbId, file.id, chunkedHash)) {
            await store.replaceChunks(
              sourceDbId,
              file.id,
              chunkedHash,
              chunks.map((c) => ({
                chunkIndex: c.index,
                content: c.content,
                tokenCount: c.tokenCount,
                sectionHint: c.sectionHint,
                charStart: c.charStart,
                charEnd: c.charEnd,
              })),
            );
            chunkStatus = 'chunked';
          } else {
            chunkStatus = 'unchanged';
          }
        }
        let embedFields: Partial<ExtractionItem> = {};
        if (store && sourceDbId && embedder) {
          if (embeddingStopped) {
            embedFields = { embeddingStatus: 'not_attempted' };
          } else {
            try {
              const r = await embedDocumentChunks({
                store,
                provider: embedder,
                sourceDbId,
                sourceDocumentId: file.id,
                batchSize: this.ctx.config.embeddingBatchSize,
                maxRetries: this.ctx.config.embeddingMaxRetries,
              });
              embeddedChunks += r.embedded;
              skippedChunks += r.skipped;
              failedChunks += r.failed;
              if (r.error) embeddingStopped = r.error;
              const failed = r.failed > 0;
              embedFields = {
                embeddingStatus: failed ? 'failed' : r.embedded > 0 ? 'embedded' : 'unchanged',
                embeddedChunks: r.embedded,
                failedChunks: r.failed,
                ...(failed
                  ? {
                      embeddingFailureReason: 'EMBEDDING_FAILED' as const,
                      embeddingMessage: EMBEDDING_GENERIC_MESSAGES[r.error?.code ?? 'HTTP_ERROR'],
                    }
                  : {}),
              };
            } catch {
              // Embedding problems never turn a stored document into a failed one.
              failedChunks += chunks.length;
              embedFields = {
                embeddingStatus: 'failed',
                embeddedChunks: 0,
                failedChunks: chunks.length,
                embeddingFailureReason: 'EMBEDDING_FAILED',
                embeddingMessage: EMBEDDING_GENERIC_MESSAGES.HTTP_ERROR,
              };
            }
          }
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
        items.push({
          ...base,
          status,
          charCount: text.length,
          chunkCount: chunks.length,
          ...(chunkStatus ? { chunkStatus } : {}),
          ...embedFields,
        });
      } catch (err) {
        const reason: ExtractionFailureReason =
          stage === 'persist'
            ? 'PERSISTENCE_FAILED'
            : stage === 'chunk'
              ? 'CHUNKING_FAILED'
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
    const embeddingStatus: EmbeddingRunInfo['status'] = !embedder
      ? 'disabled'
      : embeddingStopped
        ? 'unavailable'
        : failedChunks > 0
          ? 'partial'
          : 'completed';
    const embeddingDegraded = embeddingStatus === 'unavailable' || embeddingStatus === 'partial';
    const finalStatus = status === 'succeeded' && (note || embeddingDegraded) ? 'partial' : status;
    const embedding = this.embeddingInfo(embeddingStatus, embeddingStopped?.code);
    const totalChunks = items.reduce(
      (n, i) => n + (i.status === 'failed' ? 0 : (i.chunkCount ?? 0)),
      0,
    );
    const chunkedDocuments = items.filter((i) => i.chunkStatus === 'chunked').length;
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
          totalChunks,
          chunkedDocuments,
          embeddedChunks,
          skippedChunks,
          failedChunks,
          embedding,
          chunking: { ...chunking, fingerprint },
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
      totalChunks,
      chunkedDocuments,
      embeddedChunks,
      skippedChunks,
      failedChunks,
      embedding,
      items,
      skipped,
    };
    return { summary, documents };
  }

  private embeddingInfo(status: EmbeddingRunInfo['status'], errorCode?: string): EmbeddingRunInfo {
    return {
      status,
      provider: this.embedder?.name ?? 'none',
      model: this.embedder?.model ?? this.ctx.config.embeddingModel,
      dimension: this.embedder?.dimension ?? EMBEDDING_DIMENSION,
      ...(errorCode ? { errorCode } : {}),
    };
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
