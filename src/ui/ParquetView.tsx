import { useState } from 'react';
import { chunkKey, PARQUET_COLUMNS, planParquetRead, SAMPLE_ROWS, sampleParquetFile } from '../engine/parquet';
import type { ParquetColumn } from '../engine/parquet';
import { formatBytes, formatMs } from '../scenes/format';

const GROUP_COUNTS = [1, 5, 10, 20, 50] as const;
const SEARCH = { min: 420_000, max: 420_000 };

export function ParquetView() {
  const [groups, setGroups] = useState<number>(5);
  const [columns, setColumns] = useState<readonly ParquetColumn[]>(PARQUET_COLUMNS);
  const [isSearch, setIsSearch] = useState(false);
  const file = sampleParquetFile(groups);
  const read = planParquetRead(file, columns, isSearch ? SEARCH : null);

  return (
    <div className="parquet">
      <div className="parquet-controls">
        <fieldset>
          <legend>Columns to read</legend>
          {PARQUET_COLUMNS.map((column) => (
            <label key={column}>
              <input
                type="checkbox"
                checked={columns.includes(column)}
                onChange={() => setColumns(columns.includes(column) ? columns.filter((name) => name !== column) : [...columns, column])}
              />
              {column}
            </label>
          ))}
        </fieldset>
        <fieldset>
          <legend>Rows</legend>
          <label>
            <input type="radio" name="rows" checked={!isSearch} onChange={() => setIsSearch(false)} />
            All {SAMPLE_ROWS.toLocaleString('en')}
          </label>
          <label>
            <input type="radio" name="rows" checked={isSearch} onChange={() => setIsSearch(true)} />
            Only order {SEARCH.min.toLocaleString('en')}
          </label>
        </fieldset>
        <fieldset>
          <legend>Row groups in the file</legend>
          {GROUP_COUNTS.map((count) => (
            <label key={count}>
              <input type="radio" name="groups" checked={groups === count} onChange={() => setGroups(count)} />
              {count}
            </label>
          ))}
        </fieldset>
      </div>

      <p className="status" role="status">
        Reads {read.rowGroupsRead} of {groups} row groups, {formatBytes(read.bytes)} of {formatBytes(file.totalBytes)}, in {formatMs(read.ms)} (simulated).
      </p>

      <div className="parquet-file" role="img" aria-label={`A file with ${groups} row groups and a footer. ${read.chunks.size} column chunks are read.`}>
        <div className="parquet-row head">
          <span />
          {PARQUET_COLUMNS.map((column) => (
            <span key={column}>{column}</span>
          ))}
        </div>
        {file.rowGroups.map((group) => (
          <div className="parquet-row" key={group.index}>
            <span>Group {group.index + 1}</span>
            {group.chunks.map((chunk) => {
              const isRead = read.chunks.has(chunkKey(group.index, chunk.column));
              return (
                <span key={chunk.column} className={isRead ? 'chunk read' : 'chunk'}>
                  {groups <= 10 ? `${isRead ? 'Read' : 'Skip'} ${formatBytes(chunk.bytes)}` : isRead ? 'Read' : ''}
                </span>
              );
            })}
          </div>
        ))}
        <div className="parquet-footer">Footer: {formatBytes(file.footerBytes)}. Always read first.</div>
      </div>
      <p className="note">
        The file and its sizes are invented. Orders are sorted by order_id, which is why a search can skip row groups. The query costs in the other scenes do not use row groups.
      </p>
    </div>
  );
}
