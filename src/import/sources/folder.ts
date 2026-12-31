import { ImportError } from '../types';
import type { ImportPlatform, LogSource } from '../types';

/** Files the user picked or dropped, with their path inside the chosen folder. */
export type PickedFile = { readonly path: string; readonly file: File };

export function folderSource(picked: readonly PickedFile[], platform: ImportPlatform): LogSource {
  const files = new Map(picked.filter(({ path }) => isLogFile(path)).map(({ file }) => [file.name, file]));
  return {
    platform,
    list: () => Promise.resolve([...files.values()].map(({ name, size }) => ({ name, size }))),
    read: (name) => {
      const file = files.get(name);
      if (file === undefined) return Promise.reject(new ImportError('A log file disappeared while reading.'));
      return file.arrayBuffer();
    },
  };
}

/**
 * Accepts the table folder or the log folder itself. Never goes into folders below it, so
 * `_staged_commits` is not read: those commits may not have been accepted.
 * https://github.com/delta-io/delta/blob/master/PROTOCOL.md#delta-log-entries
 */
export function isLogFile(path: string): boolean {
  const folders = path.split('/').filter(Boolean).slice(0, -1);
  const logFolder = folders.indexOf('_delta_log');
  return logFolder === -1 ? folders.length <= 1 : logFolder === folders.length - 1;
}

/** Reads a dropped folder. */
export async function filesFromDrop(items: DataTransferItemList): Promise<PickedFile[]> {
  const entries = [...items].flatMap((item) => {
    const entry = item.webkitGetAsEntry();
    return entry === null ? [] : [entry];
  });
  return (await Promise.all(entries.map((entry) => walk(entry, '')))).flat();
}

async function walk(entry: FileSystemEntry, parent: string): Promise<PickedFile[]> {
  const path = `${parent}${entry.name}`;
  if (entry.isFile) {
    if (!isLogFile(path)) return [];
    const file = await new Promise<File>((resolve, reject) => {
      (entry as FileSystemFileEntry).file(resolve, reject);
    });
    return [{ path, file }];
  }
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  const children: FileSystemEntry[] = [];
  // The browser hands out a folder in parts, until it returns an empty one.
  for (;;) {
    const part = await new Promise<FileSystemEntry[]>((resolve, reject) => {
      reader.readEntries(resolve, reject);
    });
    if (part.length === 0) break;
    children.push(...part);
  }
  return (await Promise.all(children.map((child) => walk(child, `${path}/`)))).flat();
}
