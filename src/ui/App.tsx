import { useReducer, useState } from 'react';
import { listCommitsNewestFirst, listStoredFiles, storageTotals } from '../engine/inspect';
import { commitToText } from '../engine/log';
import { Controls } from './Controls';
import { FilesView } from './FilesView';
import { LogView } from './LogView';
import { sessionReducer, startSession } from './session';
import type { SessionAction } from './session';
import './styles.css';

export function App() {
  const [session, dispatch] = useReducer(sessionReducer, undefined, startSession);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [selectedVersion, setSelectedVersion] = useState<number | null>(null);

  const { table, error } = session;
  const commits = listCommitsNewestFirst(table);
  const selectedCommit = commits.find((commit) => commit.version === selectedVersion);
  const rawCommit = table.log.find((commit) => commit.version === selectedVersion);

  const handleAction = (action: SessionAction) => {
    dispatch(action);
    if (action === 'reset') {
      setSelectedPath(null);
      setSelectedVersion(null);
    }
  };

  return (
    <main>
      <header>
        <h1>Lakehouse Lab</h1>
        <p>Add files to a Delta Lake table and watch its storage and transaction log change together.</p>
        <p className="note">
          File sizes, data and times are simulated. Both buttons add 1,000,000 rows in one commit.
        </p>
      </header>
      <Controls onAction={handleAction} />
      {error !== null && <p role="alert">{error}</p>}
      <div className="views">
        <FilesView
          files={listStoredFiles(table)}
          totals={storageTotals(table)}
          selectedPath={selectedPath}
          selectedCommit={selectedCommit}
          onSelect={setSelectedPath}
        />
        <LogView
          commits={commits}
          selectedVersion={selectedVersion}
          selectedText={rawCommit ? commitToText(rawCommit) : ''}
          onSelect={setSelectedVersion}
        />
      </div>
    </main>
  );
}
