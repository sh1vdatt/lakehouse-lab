import type { FileFact, FileState, TableFacts } from '../engine/inspect';
import { formatBytes, formatCount } from '../scenes/format';
import { STATE_LABELS } from './fileText';

// Block area follows bytes on a fixed scale. The smallest blocks still fit a label.
const MIN_SIDE_PX = 52;
const MAX_SIDE_PX = 260;
const BYTES_AT_MIN_SIDE = 1_000_000;
const MAX_BLOCKS = 2_000;

function blockSide(bytes: number): number {
  const side = Math.round(MIN_SIDE_PX * Math.sqrt(bytes / BYTES_AT_MIN_SIDE));
  return Math.min(MAX_SIDE_PX, Math.max(MIN_SIDE_PX, side));
}

type Props = {
  facts: TableFacts;
  highlighted: ReadonlySet<string>;
  selectedPath: string | null;
  onSelect: (path: string) => void;
};

export function FilesView({ facts, highlighted, selectedPath, onSelect }: Props) {
  const { files } = facts;
  const counts = new Map<FileState, number>();
  for (const file of files) counts.set(file.state, (counts.get(file.state) ?? 0) + 1);
  if (files.length === 0) return <p className="empty">The table exists, but it has no data files yet.</p>;

  return (
    <>
      <p className="note">
        {[...counts].map(([state, count]) => `${count.toLocaleString('en')} ${STATE_LABELS[state].toLowerCase()}`).join(', ')}
      </p>
      <ul className="blocks">
        {files.slice(0, MAX_BLOCKS).map((file, index) => (
          <li key={file.path}>
            <Block
              file={file}
              number={index + 1}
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
  isHighlighted,
  isSelected,
  onSelect,
}: {
  file: FileFact;
  number: number;
  isHighlighted: boolean;
  isSelected: boolean;
  onSelect: (path: string) => void;
}) {
  const label = STATE_LABELS[file.state];
  const side = blockSide(file.size);
  return (
    <button
      type="button"
      className={`block ${file.state}${isHighlighted ? ' highlighted' : ''}`}
      style={{ width: side, height: side }}
      aria-pressed={isSelected}
      aria-label={`File ${number}, ${label}, ${formatBytes(file.size)} simulated`}
      onClick={() => onSelect(file.path)}
    >
      <span>{label}</span>
      <span>{formatBytes(file.size)}</span>
    </button>
  );
}
