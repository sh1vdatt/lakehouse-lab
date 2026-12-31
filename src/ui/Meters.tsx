import { useState } from 'react';
import { COST } from '../engine/cost';
import type { StorageTotals } from '../engine/inspect';
import { describeFilter } from '../engine/skipping';
import type { QueryCost, ReadCompleted } from '../engine/types';
import { formatBytes, formatMs, formatRows } from '../scenes/format';
import type { TableWorld } from '../scenes/world';

const PARTS = [
  { key: 'logMs', name: 'Read the log', className: 'part-log' },
  { key: 'openMs', name: 'Open files', className: 'part-open' },
  { key: 'readMs', name: 'Read data', className: 'part-read' },
  { key: 'deletionVectorMs', name: 'Apply deletion marks', className: 'part-marks' },
] as const satisfies readonly { key: keyof QueryCost; name: string; className: string }[];

/** `scaleMs` is shared by all bars on screen, so their lengths can be compared. */
export function QueryCard({ table, scaleMs, showTitle }: { table: TableWorld; scaleMs: number; showTitle: boolean }) {
  const { read, previousRead, filter, isReadStale } = table;
  return (
    <section className="card" aria-label={`Query cost, ${table.label}`}>
      <h3>{showTitle ? table.label : 'Query cost'}</h3>
      {read === null ? (
        <p className="note">{previousRead && table.error ? 'The last query failed.' : 'No query yet.'}</p>
      ) : (
        <>
          <p className="big">
            {formatMs(read.cost.totalMs)} <small>simulated</small>
          </p>
          <CostBar read={read} scaleMs={scaleMs} />
          <table className="legend">
            <tbody>
              {PARTS.filter(({ key }) => key !== 'deletionVectorMs' || read.cost[key] > 0).map(({ key, name, className }) => (
                <tr key={key}>
                  <th scope="row">
                    <span className={`swatch ${className}`} aria-hidden="true" />
                    {name}
                  </th>
                  <td>{formatMs(read.cost[key])}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="note">
            Version {read.version}, {filter ? describeFilter(filter) : 'all rows'}. {read.filesScanned.toLocaleString('en')} opened, {read.filesSkipped.toLocaleString('en')} skipped, {formatBytes(read.bytesRead)} read. The table has {formatRows(read.rows)}.
          </p>
          {isReadStale && <p className="stale">The table has changed since this query.</p>}
          {previousRead && !isReadStale && <p className="note">Query before this one: {formatMs(previousRead.cost.totalMs)}.</p>}
        </>
      )}
    </section>
  );
}

function CostBar({ read, scaleMs }: { read: ReadCompleted; scaleMs: number }) {
  const { cost } = read;
  const label = PARTS.map(({ key, name }) => `${name} ${formatMs(cost[key])}`).join(', ');
  return (
    <div className="bar" role="img" aria-label={label}>
      {PARTS.filter(({ key }) => cost[key] > 0).map(({ key, name, className }) => (
        <span key={key} className={className} style={{ width: `${(cost[key] / Math.max(1, scaleMs)) * 100}%` }} title={`${name}: ${formatMs(cost[key])}`} />
      ))}
    </div>
  );
}

export function StorageMeter({ storage, scaleBytes, label }: { storage: StorageTotals; scaleBytes: number; label: string | null }) {
  const share = (bytes: number) => `${(bytes / Math.max(1, scaleBytes)) * 100}%`;
  return (
    <section className="card" aria-label={label === null ? 'Storage' : `Storage, ${label}`}>
      <h3>{label === null ? 'Storage' : `Storage: ${label}`}</h3>
      <p className="big">
        {formatBytes(storage.bytes)} <small>simulated</small>
      </p>
      <div className="bar" role="img" aria-label={`${formatBytes(storage.activeBytes)} in use, ${formatBytes(storage.otherBytes)} not in use`}>
        {storage.activeBytes > 0 && <span className="part-active" style={{ width: share(storage.activeBytes) }} />}
        {storage.otherBytes > 0 && <span className="part-removed" style={{ width: share(storage.otherBytes) }} />}
      </div>
      <table className="legend">
        <tbody>
          <tr>
            <th scope="row">
              <span className="swatch part-active" aria-hidden="true" />
              Used by the latest version
            </th>
            <td>{formatBytes(storage.activeBytes)}</td>
          </tr>
          <tr>
            <th scope="row">
              <span className="swatch part-removed" aria-hidden="true" />
              Not used, but still stored
            </th>
            <td>{formatBytes(storage.otherBytes)}</td>
          </tr>
        </tbody>
      </table>
    </section>
  );
}

export function CostExplanation() {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <div className="explain">
      <button type="button" className="link" aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)}>
        How is this calculated?
      </button>
      {isOpen && (
        <div>
          <p>The model is invented. It shows the direction and the rough size of each effect, not real times.</p>
          <ul>
            <li>Read the log: {COST.CHECKPOINT_READ_MS} ms for a checkpoint, plus {COST.COMMIT_READ_MS} ms for each commit after it</li>
            <li>Open files: {COST.FILE_OPEN_MS} ms for each file</li>
            <li>Read data: 1 ms for every {COST.BYTES_PER_MS.toLocaleString('en')} bytes</li>
            <li>Apply deletion marks: {COST.DV_APPLY_MS} ms for each file that has them</li>
          </ul>
          <p>It assumes one worker, no cache, and that whole files are read. Real engines read in parallel, keep files in a cache, and skip columns and row groups.</p>
        </div>
      )}
    </div>
  );
}
