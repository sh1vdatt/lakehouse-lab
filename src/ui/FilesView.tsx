import { useEffect, useRef } from 'react';
import type { CommitSummary, FileState, StoredFile } from '../engine/inspect';
import { formatBytes, formatCount } from './format';

const STATE_LABELS: Record<FileState, string> = {
  active: 'Active',
  removed: 'Removed',
  orphan: 'Orphan',
};

// Block area follows bytes on a fixed scale: a 1 MB file is a MIN_SIDE_PX square.
const MIN_SIDE_PX = 52;
const BYTES_AT_MIN_SIDE = 1_000_000;

function blockSide(bytes: number): number {
  return Math.max(MIN_SIDE_PX, Math.round(MIN_SIDE_PX * Math.sqrt(bytes / BYTES_AT_MIN_SIDE)));
}

type Props = {
  files: readonly StoredFile[];
  totals: { files: number; bytes: number };
  selectedPath: string | null;
  selectedCommit: CommitSummary | undefined;
  onSelect: (path: string | null) => void;
};

export function FilesView({ files, totals, selectedPath, selectedCommit, onSelect }: Props) {
  const highlighted = new Set(selectedCommit?.addedPaths);
  const selected = files.find((file) => file.path === selectedPath);
  const listRef = useRef<HTMLUListElement>(null);
  const highlightVersion = selectedCommit?.version;

  // Bring the highlighted files into view inside the list, without moving the page.
  useEffect(() => {
    const list = listRef.current;
    const first = list?.querySelector<HTMLElement>('[data-highlighted]');
    if (list && first) list.scrollTop = first.offsetTop - list.offsetTop - 8;
  }, [highlightVersion]);

  return (
    <section className="panel" id="files" tabIndex={-1} aria-labelledby="files-heading">
      <h2 id="files-heading">Files</h2>
      <p role="status">
        <strong>{formatCount(totals.files, 'file')}</strong> in storage,{' '}
        <strong>{formatBytes(totals.bytes)}</strong> in total (simulated)
      </p>
      {selectedCommit && (
        <p className="note">
          {selectedCommit.addedPaths.length === 0
            ? `Version ${selectedCommit.version} added no files.`
            : `Version ${selectedCommit.version} added ${formatCount(selectedCommit.addedPaths.length, 'file')}, marked +v${selectedCommit.version}.`}
        </p>
      )}

      {files.length === 0 ? (
        <p className="empty">The table exists, but it has no data files yet. Add some above.</p>
      ) : (
        <ul className="blocks" ref={listRef}>
          {files.map((file, index) => {
            const isHighlighted = highlighted.has(file.path);
            const isSelected = file.path === selectedPath;
            const side = blockSide(file.size);
            return (
              <li key={file.path}>
                <button
                  type="button"
                  className={`block ${file.state}${isHighlighted ? ' highlighted' : ''}`}
                  style={{ width: side, height: side }}
                  data-highlighted={isHighlighted || undefined}
                  aria-pressed={isSelected}
                  aria-label={`File ${index + 1}, ${STATE_LABELS[file.state]}, ${formatBytes(file.size)} simulated${isHighlighted && selectedCommit ? `, added in version ${selectedCommit.version}` : ''}`}
                  onClick={() => onSelect(isSelected ? null : file.path)}
                >
                  <span>{STATE_LABELS[file.state]}</span>
                  <span>{formatBytes(file.size)}</span>
                  {isHighlighted && selectedCommit && <strong>+v{selectedCommit.version}</strong>}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {files.length > 0 && (
        <div className="details" aria-live="polite">
          {selected ? <FileDetails file={selected} /> : <p>Select a file to see its details.</p>}
        </div>
      )}
    </section>
  );
}

function FileDetails({ file }: { file: StoredFile }) {
  const { stats } = file;
  return (
    <>
      <h3>Selected file</h3>
      <dl>
        <dt>Path</dt>
        <dd className="code">{file.path}</dd>
        <dt>State</dt>
        <dd>{STATE_LABELS[file.state]}</dd>
        <dt>Size (simulated)</dt>
        <dd>
          {formatBytes(file.size)} ({file.size.toLocaleString('en')} bytes)
        </dd>
        <dt>Rows</dt>
        <dd>{stats ? stats.numRecords.toLocaleString('en') : 'Not recorded'}</dd>
      </dl>
      {stats ? (
        <table>
          <caption>Min and max per column, from the log (simulated)</caption>
          <thead>
            <tr>
              <th scope="col">Column</th>
              <th scope="col">Min</th>
              <th scope="col">Max</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(stats.minValues).map(([column, min]) => (
              <tr key={column}>
                <th scope="row">{column}</th>
                <td>{min}</td>
                <td>{stats.maxValues[column]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p>The log has no min/max stats for this file.</p>
      )}
    </>
  );
}
