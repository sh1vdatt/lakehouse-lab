import type { TableFacts } from '../engine/inspect';
import { formatCount } from '../scenes/format';

type Props = {
  facts: TableFacts;
  selectedVersion: number | null;
  onSelect: (version: number) => void;
};

export function LogView({ facts, selectedVersion, onSelect }: Props) {
  return (
    <>
      <p className="note">Newest first. Select a commit to see what is in it.</p>
      <ol className="commits">
        {facts.commits.toReversed().map((commit) => (
          <li key={commit.version}>
            <button
              type="button"
              className="commit"
              aria-pressed={commit.version === selectedVersion}
              onClick={() => onSelect(commit.version)}
            >
              <strong>Version {commit.version}</strong>
              <span>{commit.operation ?? 'Operation not recorded'}</span>
              {commit.hasCheckpoint && <span className="tag">Checkpoint</span>}
              <span className="added">{formatCount(commit.addedPaths.length, 'file')} added</span>
            </button>
          </li>
        ))}
      </ol>
    </>
  );
}
