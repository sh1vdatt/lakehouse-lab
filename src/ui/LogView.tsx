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
          <li key={commit.version} className={commit.version === facts.version ? 'is-shown' : commit.hasCheckpoint ? 'has-checkpoint' : undefined}>
            <button
              type="button"
              className={`commit${commit.version > facts.version ? ' newer' : ''}`}
              aria-pressed={commit.version === selectedVersion}
              onClick={() => onSelect(commit.version)}
            >
              <strong>Version {commit.version}</strong>
              <span>{commit.operation ?? 'Operation not recorded'}</span>
              {commit.version === facts.version && <span className="tag">On screen</span>}
              {commit.hasCheckpoint && <span className="tag">Checkpoint</span>}
              {commit.missingFiles > 0 && <span className="tag bad">Not readable</span>}
              <span className="added">
                {formatCount(commit.addedPaths.length, 'file')} added
                {commit.removedPaths.length > 0 && `, ${commit.removedPaths.length.toLocaleString('en')} removed`}
              </span>
            </button>
          </li>
        ))}
      </ol>
    </>
  );
}
