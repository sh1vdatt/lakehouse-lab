import { useEffect, useRef } from 'react';
import type { CommitFact, FileFact } from '../engine/inspect';
import { formatBytes, formatCount, formatDate } from '../scenes/format';
import { explainKind, KIND_LABELS, kindOf } from './fileText';

/** The panel for a selected file or commit. The town, the files and the log all open it. */
export function Details({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    panel.current?.scrollIntoView({ block: 'nearest' });
  }, [title]);
  return (
    <section className="details" ref={panel} aria-label={title}>
      <div className="details-head">
        <h3>{title}</h3>
        <button type="button" className="quiet" onClick={onClose}>
          Close
        </button>
      </div>
      {children}
    </section>
  );
}

type FileProps = { file: FileFact; now: number; isImported: boolean; showValues: boolean };

export function FileDetails({ file, now, isImported, showValues }: FileProps) {
  const { stats } = file;
  const columns = stats ? Object.keys(stats.minValues).filter((column) => typeof stats.minValues[column] !== 'object') : [];
  return (
    <>
      <dl>
        {showValues && (
          <>
            <dt>Path</dt>
            <dd className="code">{file.path}</dd>
          </>
        )}
        <dt>State</dt>
        <dd>
          <strong>{KIND_LABELS[kindOf(file)]}.</strong> {explainKind(file, now, isImported)}
        </dd>
        <dt>Size</dt>
        <dd>
          {formatBytes(file.size)}
          {!isImported && ' (simulated)'}
        </dd>
        {file.isDeletionVector ? (
          <>
            <dt>What it is</dt>
            <dd>A list of rows that readers must leave out of a data file.</dd>
          </>
        ) : (
          <>
            <dt>Rows in file</dt>
            <dd>{stats ? stats.numRecords.toLocaleString('en') : 'Not recorded'}</dd>
          </>
        )}
        {file.deletedRows > 0 && (
          <>
            <dt>Marked deleted</dt>
            <dd>{file.deletedRows.toLocaleString('en')}</dd>
          </>
        )}
      </dl>
      {columns.length > 0 && stats && showValues && (
        <table>
          <caption>Lowest and highest value per column, from the log{!isImported && ' (simulated)'}</caption>
          <thead>
            <tr>
              <th scope="col">Column</th>
              <th scope="col">Lowest</th>
              <th scope="col">Highest</th>
            </tr>
          </thead>
          <tbody>
            {columns.map((column) => (
              <tr key={column}>
                <th scope="row">{column}</th>
                <td>{stats.minValues[column]}</td>
                <td>{typeof stats.maxValues[column] === 'object' ? '' : stats.maxValues[column]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {!showValues && <p className="note">Paths and values are hidden. Turn on “Show paths and values” to see them.</p>}
    </>
  );
}

const MAX_TEXT = 20_000;

export function CommitDetails({ commit, text }: { commit: CommitFact; text: string | null }) {
  return (
    <>
      <dl>
        <dt>What</dt>
        <dd>
          {commit.operation ?? 'Not recorded'}: {formatCount(commit.addedPaths.length, 'file')} added, {commit.removedPaths.length.toLocaleString('en')} removed
        </dd>
        <dt>When</dt>
        <dd>{commit.timestamp > 0 ? formatDate(commit.timestamp) : 'Not recorded'}</dd>
        {commit.hasCheckpoint && (
          <>
            <dt>Checkpoint</dt>
            <dd>Yes. A reader can start here and skip every earlier commit.</dd>
          </>
        )}
        {commit.missingFiles > 0 && (
          <>
            <dt>Readable</dt>
            <dd>No. {formatCount(commit.missingFiles, 'file')} it needs {commit.missingFiles === 1 ? 'is' : 'are'} gone.</dd>
          </>
        )}
      </dl>
      {text !== null && (
        <>
          <p className="code">_delta_log/{commit.fileName}</p>
          <pre tabIndex={0} role="region" aria-label={`JSON actions in version ${commit.version}`}>
            {text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}\n… (cut short)` : text}
          </pre>
        </>
      )}
    </>
  );
}
