import { paintOf } from '../city/paint';
import type { FileFact, TableFacts } from '../engine/inspect';
import { formatBytes, formatCount } from '../scenes/format';
import { KIND_LABELS, kindOf } from './fileText';
import type { FileKind } from './fileText';

// Block area follows bytes on a fixed scale. The smallest blocks still fit a label.
const MIN_SIDE_PX = 56;
const MAX_SIDE_PX = 260;
const BYTES_AT_MIN_SIDE = 1_000_000;
const MAX_BLOCKS = 2_000;

function blockSide(bytes: number): number {
  const side = Math.round(MIN_SIDE_PX * Math.sqrt(bytes / BYTES_AT_MIN_SIDE));
  return Math.min(MAX_SIDE_PX, Math.max(MIN_SIDE_PX, side));
}

type Props = {
  facts: TableFacts;
  opened: ReadonlySet<string>;
  skipped: ReadonlySet<string>;
  highlighted: ReadonlySet<string>;
  selectedPath: string | null;
  onSelect: (path: string) => void;
};

export function FilesView({ facts, opened, skipped, highlighted, selectedPath, onSelect }: Props) {
  const { files } = facts;
  const counts = new Map<FileKind, number>();
  for (const file of files) counts.set(kindOf(file), (counts.get(kindOf(file)) ?? 0) + 1);
  if (files.length === 0) return <p className="empty">The table exists, but it has no data files yet.</p>;

  return (
    <>
      <p className="note">
        {[...counts].map(([kind, count]) => `${count.toLocaleString('en')} ${KIND_LABELS[kind].toLowerCase()}`).join(', ')}
      </p>
      <ul className="blocks">
        {files.slice(0, MAX_BLOCKS).map((file, index) => (
          <li key={file.path}>
            <Block
              file={file}
              number={index + 1}
              mark={skipped.has(file.path) ? 'Skipped' : skipped.size > 0 && opened.has(file.path) ? 'Opened' : null}
              isHighlighted={highlighted.has(file.path)}
              isSelected={selectedPath === file.path}
              onSelect={onSelect}
            />
          </li>
        ))}
      </ul>
      {files.length > MAX_BLOCKS && (
        <p className="note">
          Showing the first {MAX_BLOCKS.toLocaleString('en')} of {formatCount(files.length, 'file')}.
        </p>
      )}
    </>
  );
}

function Block({
  file,
  number,
  mark,
  isHighlighted,
  isSelected,
  onSelect,
}: {
  file: FileFact;
  number: number;
  mark: 'Skipped' | 'Opened' | null;
  isHighlighted: boolean;
  isSelected: boolean;
  onSelect: (path: string) => void;
}) {
  const kind = kindOf(file);
  const side = blockSide(file.size);
  const what = file.isDeletionVector ? 'Deletion vector' : 'File';
  return (
    <button
      type="button"
      className={`block ${kind} paint-${paintOf(number - 1)}${isHighlighted ? ' highlighted' : ''}`}
      style={{ width: side, height: side }}
      aria-pressed={isSelected}
      aria-label={`${what} ${number}, ${KIND_LABELS[kind]}, ${formatBytes(file.size)} simulated${mark ? `, ${mark.toLowerCase()} by the last query` : ''}`}
      onClick={() => onSelect(file.path)}
    >
      <span>{KIND_LABELS[kind]}</span>
      <span>{file.isDeletionVector ? 'Marks' : formatBytes(file.size)}</span>
      {mark && <strong>{mark}</strong>}
      {file.deletedRows > 0 && !mark && <strong>−{file.deletedRows.toLocaleString('en')}</strong>}
    </button>
  );
}
