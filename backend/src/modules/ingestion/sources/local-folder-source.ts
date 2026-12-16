import fs from 'node:fs/promises';
import path from 'node:path';
import type { SkippedFile, SourceDescriptor, SourceFile } from '@enterprise-rag/shared';
import {
  SUPPORTED_EXTENSIONS,
  SourceError,
  SourceFileError,
  type DocumentSource,
} from './document-source';

export const LOCAL_SOURCE_ID = 'local-documents';

const descriptor: SourceDescriptor = {
  id: LOCAL_SOURCE_ID,
  type: 'local-folder',
  displayName: 'Local documents folder',
};

export const isInsideRoot = (root: string, candidate: string): boolean => {
  const rel = path.relative(root, candidate);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
};

const toPosix = (p: string): string => p.split(path.sep).join('/');

export class LocalFolderSource implements DocumentSource {
  constructor(private readonly rootDir: string) {}

  listSources(): Promise<SourceDescriptor[]> {
    return Promise.resolve([descriptor]);
  }

  async listFiles(sourceId: string): Promise<{ files: SourceFile[]; skipped: SkippedFile[] }> {
    if (sourceId !== LOCAL_SOURCE_ID) {
      throw new SourceError('SOURCE_NOT_FOUND', 'Unknown source');
    }
    const root = await this.resolveRoot();
    const files: SourceFile[] = [];
    const skipped: SkippedFile[] = [];
    await this.walk(root, root, files, skipped);
    files.sort((a, b) =>
      a.relativePath < b.relativePath ? -1 : a.relativePath > b.relativePath ? 1 : 0,
    );
    skipped.sort((a, b) =>
      a.relativePath < b.relativePath ? -1 : a.relativePath > b.relativePath ? 1 : 0,
    );
    return { files, skipped };
  }

  async readFile(sourceId: string, fileId: string, maxBytes?: number): Promise<Buffer> {
    if (sourceId !== LOCAL_SOURCE_ID) {
      throw new SourceError('SOURCE_NOT_FOUND', 'Unknown source');
    }
    const root = await this.resolveRoot();
    const segments = fileId.split(/[\\/]/);
    const extension = path.extname(fileId).slice(1).toLowerCase();
    if (
      fileId === '' ||
      fileId.includes('\0') ||
      path.isAbsolute(fileId) ||
      path.win32.isAbsolute(fileId) ||
      segments.some((s) => s === '' || s === '.' || s === '..' || s.startsWith('.')) ||
      !(SUPPORTED_EXTENSIONS as readonly string[]).includes(extension)
    ) {
      throw new SourceFileError('FILE_NOT_FOUND', 'File not found');
    }
    let real: string;
    try {
      real = await fs.realpath(path.join(root, ...segments));
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      throw new SourceFileError(
        code === 'ENOENT' || code === 'ENOTDIR' ? 'FILE_NOT_FOUND' : 'FILE_UNREADABLE',
        'File not available',
      );
    }
    if (!isInsideRoot(root, real)) {
      throw new SourceFileError('FILE_NOT_FOUND', 'File not found');
    }
    try {
      const stat = await fs.stat(real);
      if (!stat.isFile()) throw new SourceFileError('FILE_NOT_FOUND', 'File not found');
      if (maxBytes !== undefined && stat.size > maxBytes) {
        throw new SourceFileError('FILE_TOO_LARGE', 'File exceeds the size limit');
      }
      return await fs.readFile(real);
    } catch (err) {
      if (err instanceof SourceFileError) throw err;
      throw new SourceFileError('FILE_UNREADABLE', 'File could not be read');
    }
  }

  private async resolveRoot(): Promise<string> {
    let root: string;
    try {
      root = await fs.realpath(this.rootDir);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'ENOENT') throw new SourceError('SOURCE_NOT_FOUND', 'Source folder not found');
      throw new SourceError('SOURCE_UNAVAILABLE', 'Source folder is not readable');
    }
    try {
      if (!(await fs.stat(root)).isDirectory()) throw new Error('not a directory');
      await fs.readdir(root);
    } catch {
      throw new SourceError('SOURCE_UNAVAILABLE', 'Source folder is not readable');
    }
    return root;
  }

  private async walk(
    root: string,
    dir: string,
    files: SourceFile[],
    skipped: SkippedFile[],
  ): Promise<void> {
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      skipped.push({ relativePath: toPosix(path.relative(root, dir)), reason: 'unreadable' });
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      const relativePath = toPosix(path.relative(root, full));
      if (entry.name.startsWith('.')) {
        skipped.push({ relativePath, reason: 'hidden' });
        continue;
      }
      let real: string;
      try {
        real = await fs.realpath(full);
      } catch {
        skipped.push({ relativePath, reason: 'unreadable' });
        continue;
      }
      if (!isInsideRoot(root, real)) {
        skipped.push({ relativePath, reason: 'outside-root' });
        continue;
      }
      let stat;
      try {
        stat = await fs.stat(real);
      } catch {
        skipped.push({ relativePath, reason: 'unreadable' });
        continue;
      }
      if (stat.isDirectory()) {
        // Symlinked dirs inside root are reachable via their real path; only walk real (non-link) dirs
        // to avoid loops and duplicates.
        if (entry.isDirectory()) await this.walk(root, full, files, skipped);
        else skipped.push({ relativePath, reason: 'outside-root' });
        continue;
      }
      if (!stat.isFile()) continue;
      const extension = path.extname(entry.name).slice(1).toLowerCase();
      if (!(SUPPORTED_EXTENSIONS as readonly string[]).includes(extension)) {
        skipped.push({ relativePath, reason: 'unsupported-extension' });
        continue;
      }
      files.push({
        id: relativePath,
        name: entry.name,
        relativePath,
        size: stat.size,
        modifiedAt: stat.mtime.toISOString(),
        extension,
      });
    }
  }
}
