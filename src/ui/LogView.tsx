import type { CommitSummary } from '../engine/inspect';
import { formatCount } from './format';

type Props = {
  commits: readonly CommitSummary[];
  selectedVersion: number | null;
  /** The selected commit's file contents. */
  selectedText: string;
  onSelect: (version: number | null) => void;
};

export function LogView({ commits, selectedVersion, selectedText, onSelect }: Props) {
  return (
    <section className="panel" aria-labelledby="log-heading">
      <h2 id="log-heading">Transaction log</h2>
      <p>Newest first. Select a commit to see its JSON and highlight its files.</p>
      <ol className="commits">
        {commits.map((commit) => {
          const isOpen = commit.version === selectedVersion;
          const detailsId = `commit-${commit.version}`;
          return (
            <li key={commit.version}>
              <button
                type="button"
                className="commit"
                aria-expanded={isOpen}
                aria-controls={isOpen ? detailsId : undefined}
                onClick={() => onSelect(isOpen ? null : commit.version)}
              >
                <span aria-hidden="true">{isOpen ? '▾' : '▸'}</span>
                <strong>Version {commit.version}</strong>
                <span>{commit.operation ?? 'Operation not recorded'}</span>
                <span className="added">{formatCount(commit.addedPaths.length, 'file')} added</span>
              </button>
              {isOpen && (
                <div id={detailsId} className="commit-details">
                  <p className="code">_delta_log/{commit.fileName}</p>
                  {commit.addedPaths.length > 0 && (
                    <a className="to-files" href="#files">
                      Show the highlighted files
                    </a>
                  )}
                  <pre tabIndex={0} role="region" aria-label={`JSON actions in version ${commit.version}`}>
                    {selectedText}
                  </pre>
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
