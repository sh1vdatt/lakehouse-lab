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

type BillProps = {
  table: TableWorld;
  /** Shared by all bills on screen, so their bars can be compared. */
  scaleMs: number;
  scaleBytes: number;
  /** Null for an imported table: the log does not say what is still on disk. */
  storage: StorageTotals | null;
  showTitle: boolean;
};

/** What a table costs right now: time per query, and storage. A fix often moves cost from one to the other. */
export function Bill({ table, scaleMs, scaleBytes, storage, showTitle }: BillProps) {
  const Heading = showTitle ? 'h4' : 'h3';
  return (
    <section className="bill" aria-label={showTitle ? `Costs, ${table.label}` : 'Costs'}>
      <div className="bill-paper">
        {showTitle && <h3>{table.label}</h3>}
        <div className="bill-part">
          <Heading>Query cost</Heading>
          <QueryLines table={table} scaleMs={scaleMs} />
        </div>
        {storage !== null && (
          <div className="bill-part">
            <Heading>Storage</Heading>
            <StorageLines storage={storage} scaleBytes={scaleBytes} />
          </div>
        )}
      </div>
    </section>
  );
}

function Line({ name, className, value }: { name: string; className: string; value: string }) {
  return (
    <tr>
      <th scope="row">
        <span className="line-name">
          <span className={`swatch ${className}`} aria-hidden="true" />
          {name}
        </span>
      </th>
      <td>{value}</td>
    </tr>
  );
}

function QueryLines({ table, scaleMs }: { table: TableWorld; scaleMs: number }) {
  const { read, previousRead, filter, isReadStale } = table;
  if (read === null) return <p className="note">{previousRead && table.error ? 'The last query failed.' : 'No query yet.'}</p>;
  return (
    <>
      <p className="big">
        {formatMs(read.cost.totalMs)} <small>simulated</small>
      </p>
      <CostBar read={read} scaleMs={scaleMs} />
      <table className="lines">
        <tbody>
          {PARTS.filter(({ key }) => key !== 'deletionVectorMs' || read.cost[key] > 0).map(({ key, name, className }) => (
            <Line key={key} name={name} className={className} value={formatMs(read.cost[key])} />
          ))}
        </tbody>
      </table>
      <p className="note">
        Version {read.version}, {filter ? describeFilter(filter) : 'all rows'}. {read.filesScanned.toLocaleString('en')} opened, {read.filesSkipped.toLocaleString('en')} skipped, {formatBytes(read.bytesRead)} read. The table has {formatRows(read.rows)}.
      </p>
      {isReadStale && <p className="stale">The table has changed since this query.</p>}
      {previousRead && !isReadStale && <p className="note">Query before this one: {formatMs(previousRead.cost.totalMs)}.</p>}
    </>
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

function StorageLines({ storage, scaleBytes }: { storage: StorageTotals; scaleBytes: number }) {
  const share = (bytes: number) => `${(bytes / Math.max(1, scaleBytes)) * 100}%`;
  return (
    <>
      <p className="big">
        {formatBytes(storage.bytes)} <small>simulated</small>
      </p>
      <div className="bar" role="img" aria-label={`${formatBytes(storage.activeBytes)} in use, ${formatBytes(storage.otherBytes)} not in use`}>
        {storage.activeBytes > 0 && <span className="part-active" style={{ width: share(storage.activeBytes) }} />}
        {storage.otherBytes > 0 && <span className="part-removed" style={{ width: share(storage.otherBytes) }} />}
      </div>
      <table className="lines">
        <tbody>
          <Line name="In the latest version" className="part-active" value={formatBytes(storage.activeBytes)} />
          <Line name="Out of use, still stored" className="part-removed" value={formatBytes(storage.otherBytes)} />
        </tbody>
      </table>
    </>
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
