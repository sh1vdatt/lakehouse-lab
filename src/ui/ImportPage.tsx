import { useState } from 'react';
import { tableFacts } from '../engine/inspect';
import { commitTime } from '../engine/log';
import type { TableState } from '../engine/types';
import { importLog } from '../import/importLog';
import { DIFFERENCE_LINKS, DIFFERENCES, PLATFORMS } from '../import/platforms';
import { filesFromDrop, folderSource } from '../import/sources/folder';
import type { PickedFile } from '../import/sources/folder';
import { sampleSource } from '../import/sources/sample';
import { ImportError } from '../import/types';
import type { LogSource } from '../import/types';
import { formatBytes, formatCount } from '../scenes/format';
import { newTable, runQuery } from '../scenes/world';
import type { TableWorld } from '../scenes/world';
import { AdvisorPage } from './AdvisorPage';
import { Stage } from './Stage';

type PlatformName = keyof typeof PLATFORMS;

/** Imported tables get the same shape as simulated ones, but nothing here can change them. */
function toWorld(state: TableState): TableWorld {
  const last = state.log.at(-1);
  return { ...newTable('imported', 'Your table'), state, now: last ? commitTime(last) : 0, events: [] };
}

export function ImportPage() {
  const [table, setTable] = useState<TableWorld | null>(null);
  const [platform, setPlatform] = useState<PlatformName>('fabric');
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showValues, setShowValues] = useState(false);
  const [showAdvice, setShowAdvice] = useState(false);

  const open = async (getSource: () => LogSource | Promise<LogSource>) => {
    setError(null);
    setProgress(0);
    try {
      setTable(toWorld(await importLog(await getSource(), setProgress)));
      setShowValues(false);
    } catch (problem) {
      // Other errors could quote the log, so they are not shown or logged.
      setError(problem instanceof ImportError ? problem.message : 'The log could not be read.');
    } finally {
      setProgress(null);
    }
  };
  const openFiles = (picked: Promise<PickedFile[]> | PickedFile[]) => open(async () => folderSource(await picked, platform));

  if (table !== null && showAdvice) {
    const active = tableFacts(table.state).files.filter((file) => file.state === 'active' && !file.isDeletionVector);
    return (
      <>
        <div className="page narrow">
          <button type="button" onClick={() => setShowAdvice(false)}>
            Back to your table
          </button>
        </div>
        <AdvisorPage known={{ tableBytes: active.reduce((total, file) => total + file.size, 0), fileCount: active.length }} />
      </>
    );
  }

  if (table !== null) {
    const facts = tableFacts(table.state);
    const active = facts.files.filter((file) => file.state === 'active' && !file.isDeletionVector);
    const first = table.state.log[0]?.version ?? 0;
    return (
      <main className="page">
        <h1>Your table</h1>
        <div className="scene">
          <section className="step" aria-label="Your table">
            <p>
              <strong>{formatCount(active.length, 'file')}</strong> in use, <strong>{formatBytes(active.reduce((total, file) => total + file.size, 0))}</strong>. Versions {first} to {facts.latestVersion}.
            </p>
            {first > 0 && <p className="note">The log starts at a checkpoint, because older entries were cleaned up. Earlier versions cannot be shown.</p>}
            <button type="button" className="primary" onClick={() => setTable(runQuery(table))}>
              Run a simulated query
            </button>
            <button type="button" onClick={() => setShowAdvice(true)}>
              Get advice for this table
            </button>
            <label className="switch">
              <input type="checkbox" checked={showValues} onChange={(event) => setShowValues(event.target.checked)} />
              Show paths and values
            </label>
            <p className="note">
              This is read-only. We see the log, not the storage folder. So removed files may or may not still be on disk, and orphan files cannot be shown.
            </p>
            <button type="button" className="quiet" onClick={() => setTable(null)}>
              Close this table
            </button>
          </section>
          <Stage world={{ tables: [table] }} onChange={(change) => setTable((current) => (current ? (change({ tables: [current] }).tables[0] ?? current) : current))} isImported showValues={showValues} />
        </div>
      </main>
    );
  }

  return (
    <main className="page narrow">
      <h1>Open your own table</h1>
      <p>Choose the _delta_log folder of a Delta table, and walk through its versions.</p>
      <div
        className="drop"
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          void openFiles(filesFromDrop(event.dataTransfer.items));
        }}
      >
        <label className="button primary" htmlFor="folder">
          Choose folder
        </label>
        <input
          id="folder"
          type="file"
          multiple
          // React has no type for this attribute, but every current browser supports it.
          {...{ webkitdirectory: '' }}
          disabled={progress !== null}
          onChange={(event) => {
            const picked = [...(event.target.files ?? [])].map((file) => ({ path: file.webkitRelativePath || file.name, file }));
            event.target.value = '';
            if (picked.length > 0) void openFiles(picked);
          }}
        />
        <span>or drop it here</span>
        <button type="button" onClick={() => void open(sampleSource)} disabled={progress !== null}>
          Try a made-up sample
        </button>
      </div>
      <p>
        <strong>Your files stay in this browser tab.</strong> Check your company’s rules before you open a work table here.
      </p>
      <p role="status">{progress !== null && `Reading… ${Math.round(progress * 100)}%`}</p>
      {error !== null && (
        <p role="alert" className="status bad">
          {error}
        </p>
      )}

      <h2>How to get the folder</h2>
      <div className="form">
        <div>
          <label htmlFor="platform">Platform</label>
          <select id="platform" value={platform} onChange={(event) => setPlatform(event.target.value as PlatformName)}>
            {Object.entries(PLATFORMS).map(([key, info]) => (
              <option key={key} value={key}>
                {info.name}
              </option>
            ))}
          </select>
        </div>
      </div>
      {PLATFORMS[platform].guides.map((guide) => (
        <section key={guide.title}>
          <h3>{guide.title}</h3>
          <p>
            {guide.steps}{' '}
            {guide.links.map((link) => (
              <a key={link.url} href={link.url}>
                {link.text}
              </a>
            ))}
          </p>
        </section>
      ))}

      <h2>How the platforms differ</h2>
      <div className="scroll" tabIndex={0} role="region" aria-label="Platform differences">
        <table>
          <thead>
            <tr>
              <th scope="col" />
              <th scope="col">Open source</th>
              <th scope="col">Fabric Spark</th>
              <th scope="col">Databricks</th>
            </tr>
          </thead>
          <tbody>
            {DIFFERENCES.map((row) => (
              <tr key={row.topic}>
                <th scope="row">{row.topic}</th>
                <td>{row.oss}</td>
                <td>{row.fabric}</td>
                <td>{row.databricks}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="note links">
        Sources:{' '}
        {DIFFERENCE_LINKS.map((link) => (
          <a key={link.url} href={link.url}>
            {link.text}
          </a>
        ))}
      </p>
    </main>
  );
}
