import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { SourceFileError } from '../document-source';
import { LOCAL_SOURCE_ID, LocalFolderSource } from '../local-folder-source';

let tmp: string;
let root: string;

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'rag-read-'));
  root = path.join(tmp, 'docs');
  await fs.mkdir(path.join(root, 'sub'), { recursive: true });
  await fs.writeFile(path.join(root, 'a.txt'), 'hello');
  await fs.writeFile(path.join(root, 'sub', 'b.md'), '# b');
  await fs.writeFile(path.join(root, '.hidden.txt'), 'h');
  await fs.writeFile(path.join(root, 'x.exe'), 'x');
  await fs.writeFile(path.join(tmp, 'secret.txt'), 'secret');
});

afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

const codeOf = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
  } catch (err) {
    return err instanceof SourceFileError ? err.code : `OTHER:${String(err)}`;
  }
  return 'NO_ERROR';
};

describe('LocalFolderSource.readFile', () => {
  const src = () => new LocalFolderSource(root);

  it('reads a file, including in a subfolder', async () => {
    expect((await src().readFile(LOCAL_SOURCE_ID, 'a.txt')).toString()).toBe('hello');
    expect((await src().readFile(LOCAL_SOURCE_ID, 'sub/b.md')).toString()).toBe('# b');
  });

  it('refuses traversal, absolute, hidden, unsupported and empty ids', async () => {
    const ids = [
      '../secret.txt',
      'sub/../../secret.txt',
      '..\\secret.txt',
      path.join(tmp, 'secret.txt'),
      '/etc/passwd.txt',
      '.hidden.txt',
      'x.exe',
      '',
      'sub',
      'a.txt\0.pdf',
    ];
    for (const id of ids) {
      expect(await codeOf(src().readFile(LOCAL_SOURCE_ID, id))).toBe('FILE_NOT_FOUND');
    }
  });

  it('reports a missing file as FILE_NOT_FOUND', async () => {
    expect(await codeOf(src().readFile(LOCAL_SOURCE_ID, 'nope.txt'))).toBe('FILE_NOT_FOUND');
  });

  it('refuses a symlink escaping the root', async () => {
    try {
      await fs.symlink(path.join(tmp, 'secret.txt'), path.join(root, 'link.txt'));
    } catch {
      return; // symlink creation not permitted on this host
    }
    expect(await codeOf(src().readFile(LOCAL_SOURCE_ID, 'link.txt'))).toBe('FILE_NOT_FOUND');
  });

  it('rejects files over maxBytes before reading', async () => {
    expect(await codeOf(src().readFile(LOCAL_SOURCE_ID, 'a.txt', 4))).toBe('FILE_TOO_LARGE');
    expect((await src().readFile(LOCAL_SOURCE_ID, 'a.txt', 5)).toString()).toBe('hello');
  });
});
