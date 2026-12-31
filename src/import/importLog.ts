import type { Commit, TableState } from '../engine/types';
import { buildTable, LIMITS, parseCheckpoint, parseCommit, planImport } from './parse';
import { ImportError } from './types';
import type { LogSource } from './types';

const FILES_BETWEEN_PAUSES = 50;

/** Reads a log source without freezing the page. Nothing is sent or stored anywhere. */
export async function importLog(source: LogSource, onProgress?: (share: number) => void): Promise<TableState> {
  const files = await source.list();
  const plan = planImport(files);
  const needed = new Set([...plan.commits.map((file) => file.name), ...(plan.checkpoint ? [plan.checkpoint.name] : [])]);
  const bytes = files.reduce((total, file) => total + (needed.has(file.name) ? file.size : 0), 0);
  if (needed.size > LIMITS.files || bytes > LIMITS.bytes) {
    throw new ImportError(
      `This log is too big for the browser: ${needed.size.toLocaleString('en')} files, ${Math.round(bytes / 1e6)} MB. The limit is ${LIMITS.files.toLocaleString('en')} files and ${LIMITS.bytes / 1e6} MB.`,
    );
  }

  const log: Commit[] = [];
  if (plan.checkpoint) {
    const rows = await readParquet(await source.read(plan.checkpoint.name));
    log.push(parseCheckpoint(plan.checkpoint.version, rows));
  }
  const decoder = new TextDecoder();
  for (const [index, { name, version }] of plan.commits.entries()) {
    log.push(parseCommit(version, decoder.decode(await source.read(name))));
    if (index % FILES_BETWEEN_PAUSES === 0) {
      onProgress?.(index / plan.commits.length);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }
  return buildTable(plan, log);
}

/** Loaded only when a log starts at a checkpoint. */
async function readParquet(file: ArrayBuffer): Promise<unknown[]> {
  const { parquetReadObjects } = await import('hyparquet');
  try {
    return await parquetReadObjects({ file });
  } catch {
    throw new ImportError('The checkpoint file could not be read. It may be damaged, or use a compression this app does not support.');
  }
}
