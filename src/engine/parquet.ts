// The inside of one made-up Parquet file, for scene 1. The main cost model does not use
// this: it always reads whole files.
//
// A file has row groups. Each row group has one column chunk per column. The footer at
// the end of the file says where each chunk is, and can hold its min and max.
// https://github.com/apache/parquet-format

export type ParquetColumn = 'order_id' | 'order_date' | 'amount';

/** INVENTED sizes, for a file of 1,000,000 rows. */
const COLUMN_BYTES_PER_ROW: Readonly<Record<ParquetColumn, number>> = {
  order_id: 8,
  order_date: 4,
  amount: 8,
};
const FOOTER_BASE_BYTES = 1_000;
const FOOTER_BYTES_PER_CHUNK = 200;
/** Each separate piece of a file that is read costs one request. */
const READ_REQUEST_MS = 5;
const BYTES_PER_MS = 100_000;

export const PARQUET_COLUMNS = Object.keys(COLUMN_BYTES_PER_ROW) as readonly ParquetColumn[];
export const SAMPLE_ROWS = 1_000_000;

export type ColumnChunk = {
  readonly column: ParquetColumn;
  readonly bytes: number;
  /** Only `order_id` is sorted in the sample, so only its ranges can be told apart. */
  readonly min: number;
  readonly max: number;
};

export type RowGroup = { readonly index: number; readonly rows: number; readonly chunks: readonly ColumnChunk[] };

export type ParquetFile = {
  readonly rowGroups: readonly RowGroup[];
  readonly footerBytes: number;
  readonly totalBytes: number;
};

export function sampleParquetFile(rowGroupCount: number): ParquetFile {
  const rowGroups = Array.from({ length: rowGroupCount }, (_, index): RowGroup => {
    const first = Math.floor((SAMPLE_ROWS * index) / rowGroupCount);
    const end = Math.floor((SAMPLE_ROWS * (index + 1)) / rowGroupCount);
    const rows = end - first;
    const range: Record<ParquetColumn, readonly [number, number]> = {
      order_id: [first + 1, end],
      order_date: [20_260_101, 20_260_101],
      amount: [1, 500],
    };
    return {
      index,
      rows,
      chunks: PARQUET_COLUMNS.map((column) => ({
        column,
        bytes: rows * COLUMN_BYTES_PER_ROW[column],
        min: range[column][0],
        max: range[column][1],
      })),
    };
  });
  const footerBytes = FOOTER_BASE_BYTES + rowGroupCount * PARQUET_COLUMNS.length * FOOTER_BYTES_PER_CHUNK;
  const dataBytes = rowGroups.reduce(
    (total, group) => total + group.chunks.reduce((sum, chunk) => sum + chunk.bytes, 0),
    0,
  );
  return { rowGroups, footerBytes, totalBytes: dataBytes + footerBytes };
}

export type ParquetRead = {
  /** Keys such as "3:amount". */
  readonly chunks: ReadonlySet<string>;
  readonly rowGroupsRead: number;
  readonly bytes: number;
  /** Simulated. */
  readonly ms: number;
};

export const chunkKey = (rowGroup: number, column: ParquetColumn) => `${rowGroup}:${column}`;

/**
 * Reads the footer first, then only the chunks of the chosen columns, in the row groups
 * whose `order_id` range can match.
 */
export function planParquetRead(
  file: ParquetFile,
  columns: readonly ParquetColumn[],
  orderIds: { readonly min: number; readonly max: number } | null,
): ParquetRead {
  const groups = file.rowGroups.filter((group) => {
    const ids = group.chunks.find((chunk) => chunk.column === 'order_id');
    return orderIds === null || ids === undefined || (ids.min <= orderIds.max && ids.max >= orderIds.min);
  });
  // The filter column has to be read too.
  const needed = new Set(orderIds === null ? columns : [...columns, 'order_id' as const]);
  const chunks = groups.flatMap((group) => group.chunks.filter((chunk) => needed.has(chunk.column)).map((chunk) => ({ group, chunk })));
  const bytes = file.footerBytes + chunks.reduce((total, { chunk }) => total + chunk.bytes, 0);
  return {
    chunks: new Set(chunks.map(({ group, chunk }) => chunkKey(group.index, chunk.column))),
    rowGroupsRead: groups.length,
    bytes,
    ms: (1 + chunks.length) * READ_REQUEST_MS + bytes / BYTES_PER_MS,
  };
}
