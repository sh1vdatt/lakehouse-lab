import { useState } from 'react';
import { COST } from '../engine/cost';
import type { QueryCost, ReadCompleted } from '../engine/types';
import { formatBytes, formatCount, formatMs, formatRows } from '../scenes/format';
import type { TableWorld } from '../scenes/world';

const PARTS = [
  { key: 'logMs', name: 'Read the log', className: 'part-log' },
  { key: 'openMs', name: 'Open files', className: 'part-open' },
  { key: 'readMs', name: 'Read data', className: 'part-read' },
] as const satisfies readonly { key: keyof QueryCost; name: string; className: string }[];

/** `scaleMs` is shared by all bars on screen, so their lengths can be compared. */
export function QueryCard({ table, scaleMs, showTitle }: { table: TableWorld; scaleMs: number; showTitle: boolean }) {
  const { read } = table;
  return (
    <section className="card" aria-label={`Query cost, ${table.label}`}>
      <h3>{showTitle ? table.label : 'Query cost'}</h3>
      {read === null ? (
        <p className="note">No query yet.</p>
      ) : (
        <>
          <p className="big">
            {formatMs(read.cost.totalMs)} <small>simulated</small>
          </p>
          <CostBar read={read} scaleMs={scaleMs} />
          <table className="legend">
            <tbody>
              {PARTS.map(({ key, name, className }) => (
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
            Version {read.version}, all rows. {formatCount(read.filesScanned, 'file')} opened, {formatBytes(read.bytesRead)} read. The table has {formatRows(read.rows)}.
          </p>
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
          </ul>
          <p>It assumes one worker, no cache, and that whole files are read. Real engines read in parallel, keep files in a cache, and skip columns and row groups.</p>
        </div>
      )}
    </div>
  );
}
