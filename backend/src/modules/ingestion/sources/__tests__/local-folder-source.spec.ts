import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { SourceError } from '../document-source';
import { LOCAL_SOURCE_ID, LocalFolderSource, isInsideRoot } from '../local-folder-source';

let tmp: string;
let root: string;

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'rag-src-'));
  root = path.join(tmp, 'docs');
  await fs.mkdir(root);
});

afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

const write = async (rel: string, content = 'x'): Promise<void> => {
  const full = path.join(root, rel);
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, content);
};

const canSymlink = async (): Promise<boolean> => {
  try {
    await fs.symlink(tmp, path.join(tmp, 'probe'), 'dir');
    return true;
  } catch {
    return false;
  }
};

describe('LocalFolderSource', () => {
  it('lists the single source', async () => {
    expect(await new LocalFolderSource(root).listSources()).toEqual([
      { id: LOCAL_SOURCE_ID, type: 'local-folder', displayName: 'Local documents folder' },
    ]);
  });

  it('lists flat and nested files with metadata, sorted', async () => {
    await write('b.txt', 'hello');
    await write('it/a.md', 'abc');
    const { files, skipped } = await new LocalFolderSource(root).listFiles(LOCAL_SOURCE_ID);
    expect(files.map((f) => f.id)).toEqual(['b.txt', 'it/a.md']);
    expect(files[0]).toMatchObject({
      name: 'b.txt',
      relativePath: 'b.txt',
      size: 5,
      extension: 'txt',
    });
    expect(new Date(files[0].modifiedAt).toISOString()).toBe(files[0].modifiedAt);
    expect(skipped).toEqual([]);
  });

  it('skips unsupported and hidden entries and reports them', async () => {
    await write('ok.pdf');
    await write('run.exe');
    await write('noext');
    await write('.secret.txt');
    await write('.git/config.txt');
    const { files, skipped } = await new LocalFolderSource(root).listFiles(LOCAL_SOURCE_ID);
    expect(files.map((f) => f.id)).toEqual(['ok.pdf']);
    expect(skipped).toEqual(
      expect.arrayContaining([
        { relativePath: 'run.exe', reason: 'unsupported-extension' },
        { relativePath: 'noext', reason: 'unsupported-extension' },
        { relativePath: '.secret.txt', reason: 'hidden' },
        { relativePath: '.git', reason: 'hidden' },
      ]),
    );
    expect(skipped).toHaveLength(4);
  });

  it('matches extensions case-insensitively', async () => {
    await write('A.PDF');
    const { files } = await new LocalFolderSource(root).listFiles(LOCAL_SOURCE_ID);
    expect(files).toHaveLength(1);
    expect(files[0].extension).toBe('pdf');
  });

  it('returns an empty list for an empty folder', async () => {
    expect(await new LocalFolderSource(root).listFiles(LOCAL_SOURCE_ID)).toEqual({
      files: [],
      skipped: [],
    });
  });

  it('throws SOURCE_NOT_FOUND for a missing folder', async () => {
    await expect(
      new LocalFolderSource(path.join(tmp, 'missing')).listFiles(LOCAL_SOURCE_ID),
    ).rejects.toMatchObject({ code: 'SOURCE_NOT_FOUND' });
  });

  it('throws SOURCE_UNAVAILABLE when the root is a file', async () => {
    await write('f.txt');
    const err = await new LocalFolderSource(path.join(root, 'f.txt'))
      .listFiles(LOCAL_SOURCE_ID)
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SourceError);
    expect((err as SourceError).code).toBe('SOURCE_UNAVAILABLE');
  });

  it('throws SOURCE_NOT_FOUND for an unknown source id', async () => {
    await expect(new LocalFolderSource(root).listFiles('nope')).rejects.toMatchObject({
      code: 'SOURCE_NOT_FOUND',
    });
  });

  it('skips symlinks that point outside the root', async () => {
    if (!(await canSymlink())) return; // symlink creation not permitted on this host
    await fs.mkdir(path.join(tmp, 'outside'));
    await fs.writeFile(path.join(tmp, 'outside', 'leak.txt'), 'secret');
    await fs.symlink(path.join(tmp, 'outside', 'leak.txt'), path.join(root, 'link.txt'));
    await fs.symlink(path.join(tmp, 'outside'), path.join(root, 'linkdir'), 'dir');
    const { files, skipped } = await new LocalFolderSource(root).listFiles(LOCAL_SOURCE_ID);
    expect(files).toEqual([]);
    expect(skipped).toEqual(
      expect.arrayContaining([
        { relativePath: 'link.txt', reason: 'outside-root' },
        { relativePath: 'linkdir', reason: 'outside-root' },
      ]),
    );
  });
});

describe('isInsideRoot', () => {
  it('accepts descendants and rejects the root, siblings and parents', () => {
    const r = path.resolve('/a/root');
    expect(isInsideRoot(r, path.join(r, 'x', 'y.txt'))).toBe(true);
    expect(isInsideRoot(r, r)).toBe(false);
    expect(isInsideRoot(r, path.resolve('/a/root-other/x.txt'))).toBe(false);
    expect(isInsideRoot(r, path.resolve('/a/x.txt'))).toBe(false);
  });
});
