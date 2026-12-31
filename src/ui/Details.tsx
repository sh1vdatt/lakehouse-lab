import { useEffect, useRef } from 'react';
import type { CommitFact, FileFact } from '../engine/inspect';
import { formatBytes, formatCount, formatDate } from '../scenes/format';
import { STATE_LABELS, STATE_TEXT } from './fileText';

/** The panel for a selected file or commit. The files and the log both open it. */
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

export function FileDetails({ file }: { file: FileFact }) {
  const { stats } = file;
  return (
    <>
      <dl>
        <dt>Path</dt>
        <dd className="code">{file.path}</dd>
        <dt>State</dt>
        <dd>
          <strong>{STATE_LABELS[file.state]}.</strong> {STATE_TEXT[file.state]}
        </dd>
        <dt>Size</dt>
        <dd>{formatBytes(file.size)} (simulated)</dd>
        <dt>Rows in file</dt>
        <dd>{stats ? stats.numRecords.toLocaleString('en') : 'Not recorded'}</dd>
      </dl>
      {stats && (
        <table>
          <caption>Lowest and highest value per column, from the log (simulated)</caption>
          <thead>
            <tr>
              <th scope="col">Column</th>
              <th scope="col">Lowest</th>
              <th scope="col">Highest</th>
            </tr>
          </thead>
          <tbody>
            {Object.keys(stats.minValues).map((column) => (
              <tr key={column}>
                <th scope="row">{column}</th>
                <td>{stats.minValues[column]}</td>
                <td>{stats.maxValues[column]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

const MAX_TEXT = 20_000;

export function CommitDetails({ commit, text }: { commit: CommitFact; text: string }) {
  return (
    <>
      <dl>
        <dt>What</dt>
        <dd>
          {commit.operation ?? 'Not recorded'}: {formatCount(commit.addedPaths.length, 'file')} added
        </dd>
        <dt>When</dt>
        <dd>{commit.timestamp > 0 ? formatDate(commit.timestamp) : 'Not recorded'}</dd>
        {commit.hasCheckpoint && (
          <>
            <dt>Checkpoint</dt>
            <dd>Yes. A reader can start here and skip every earlier commit.</dd>
          </>
        )}
      </dl>
      <p className="code">_delta_log/{commit.fileName}</p>
      <pre tabIndex={0} role="region" aria-label={`JSON actions in version ${commit.version}`}>
        {text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}\n… (cut short)` : text}
      </pre>
    </>
  );
}
