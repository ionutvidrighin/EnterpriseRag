import type { NextFunction, Request, Response } from 'express';
import type {
  IngestionRunRequest,
  IngestionRunSummary,
  ModuleHealth,
  SourceFilesResponse,
} from '@enterprise-rag/shared';
import { HttpError } from '../../middleware/http-error';
import type { IngestionService } from './ingestion-service';
import { SourceError } from './sources/document-source';

const HINT = 'Check DOCUMENTS_DIR and the folder mount';

export class IngestionController {
  constructor(private readonly service: IngestionService) {}

  getHealth(): ModuleHealth {
    return this.service.getHealth();
  }

  getSourceFiles = async (
    _req: Request,
    res: Response<SourceFilesResponse>,
    next: NextFunction,
  ): Promise<void> => {
    try {
      res.json(await this.service.listSourceFiles());
    } catch (err) {
      next(this.mapError(err));
    }
  };

  postIngestionRun = async (
    req: Request,
    res: Response<IngestionRunSummary>,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const body: unknown = req.body ?? {};
      if (typeof body !== 'object' || body === null || Array.isArray(body)) {
        throw new HttpError(400, 'VALIDATION_ERROR', 'Request body must be a JSON object');
      }
      const { mode, includeText } = body as Record<string, unknown>;
      if (mode !== undefined && mode !== 'full') {
        throw new HttpError(400, 'VALIDATION_ERROR', "Only mode 'full' is supported");
      }
      if (includeText !== undefined && typeof includeText !== 'boolean') {
        throw new HttpError(400, 'VALIDATION_ERROR', 'includeText must be a boolean');
      }
      const request: IngestionRunRequest = { mode, includeText };
      res.json(await this.service.runIngestion(request));
    } catch (err) {
      next(this.mapError(err));
    }
  };

  private mapError(err: unknown): unknown {
    if (err instanceof SourceError) {
      return err.code === 'SOURCE_NOT_FOUND'
        ? new HttpError(404, 'SOURCE_NOT_FOUND', 'Document source folder not found', HINT)
        : new HttpError(503, 'SOURCE_UNAVAILABLE', 'Document source folder is not readable', HINT);
    }
    return err;
  }
}
