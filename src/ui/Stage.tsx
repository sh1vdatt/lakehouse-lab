import { useMemo, useState } from 'react';
import { tableFacts } from '../engine/inspect';
import { commitToText } from '../engine/log';
import { describeEvents } from '../scenes/describe';
import { formatDate } from '../scenes/format';
import { viewVersion } from '../scenes/world';
import type { TableWorld, World } from '../scenes/world';
import { CommitDetails, Details, FileDetails } from './Details';
import { FilesView } from './FilesView';
import { LogView } from './LogView';
import { CostExplanation, QueryCard, StorageMeter } from './Meters';

const TABS = ['Files', 'Log'] as const;
export type Tab = (typeof TABS)[number];

// The choice stays while you move between scenes.
let chosenTab: Tab = 'Files';
function rememberTab(tab: Tab) {
  chosenTab = tab;
}

type Selection = { readonly tableId: string; readonly path: string } | { readonly tableId: string; readonly version: number };

type Props = {
  world: World;
  onChange: (change: (world: World) => World) => void;
};

export function Stage({ world, onChange }: Props) {
  const [current, setCurrent] = useState<Tab>(chosenTab);
  const [selection, setSelection] = useState<Selection | null>(null);

  const choose = (next: Tab) => {
    rememberTab(next);
    setCurrent(next);
  };

  const tables = useMemo(
    () => world.tables.map((table) => ({ table, facts: tableFacts(table.state, table.viewVersion ?? undefined) })),
    [world],
  );
  const isPair = tables.length > 1;
  const scaleMs = Math.max(...world.tables.flatMap((table) => [table.read?.cost.totalMs ?? 0, table.previousRead?.cost.totalMs ?? 0]));
  const scaleBytes = Math.max(...tables.map(({ facts }) => facts.storage.bytes));

  return (
    <div className="stage">
      <div className="stage-main">
        <div className="tabs" role="tablist" aria-label="Views of the table">
          {TABS.map((name) => (
            <button
              key={name}
              type="button"
              role="tab"
              id={`tab-${name}`}
              aria-selected={name === current}
              aria-controls="stage-view"
              tabIndex={name === current ? 0 : -1}
              onClick={() => choose(name)}
              onKeyDown={(event) => {
                const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
                if (step === 0) return;
                const next = TABS[(TABS.indexOf(name) + step + TABS.length) % TABS.length];
                if (next === undefined) return;
                choose(next);
                document.getElementById(`tab-${next}`)?.focus();
              }}
            >
              {name}
            </button>
          ))}
        </div>
        <div id="stage-view" role="tabpanel" aria-labelledby={`tab-${current}`} className="view">
          <div className={isPair ? 'pair' : undefined}>
            {tables.map(({ table, facts }) => {
              const own = selection?.tableId === table.id ? selection : null;
              const commit = own && 'version' in own ? facts.commits.find(({ version }) => version === own.version) : undefined;
              return (
                <section key={table.id} aria-label={`${current}, ${table.label}`}>
                  {isPair && <h3>{table.label}</h3>}
                  {current === 'Files' ? (
                    <FilesView
                      facts={facts}
                      highlighted={new Set(commit?.addedPaths)}
                      selectedPath={own && 'path' in own ? own.path : null}
                      onSelect={(path) => setSelection({ tableId: table.id, path })}
                    />
                  ) : (
                    <LogView facts={facts} selectedVersion={own && 'version' in own ? own.version : null} onSelect={(version) => setSelection({ tableId: table.id, version })} />
                  )}
                </section>
              );
            })}
          </div>
        </div>

        {tables.map(({ table }) => (
          <p key={table.id} className={table.error === null ? 'status' : 'status bad'} role="status">
            {statusText(table, isPair)}
          </p>
        ))}
        {tables.length === 1 && tables[0] && <Timeline table={tables[0].table} onChange={onChange} />}
        <SelectionDetails selection={selection} world={world} onClose={() => setSelection(null)} />
      </div>

      <div className="stage-side">
        {tables.map(({ table }) => (
          <QueryCard key={table.id} table={table} scaleMs={scaleMs} showTitle={isPair} />
        ))}
        <CostExplanation />
        {tables.map(({ table, facts }) => (
          <StorageMeter key={table.id} storage={facts.storage} scaleBytes={scaleBytes} label={isPair ? table.label : null} />
        ))}
      </div>
    </div>
  );
}

function statusText(table: TableWorld, isPair: boolean): string {
  const text = table.error ?? describeEvents(table.events);
  return isPair && text !== '' ? `${table.label}: ${text}` : text;
}

function Timeline({ table, onChange }: { table: TableWorld; onChange: Props['onChange'] }) {
  const latest = table.state.log.at(-1)?.version ?? 0;
  const version = table.viewVersion ?? latest;
  if (latest === 0) return null;
  return (
    <div className="timeline">
      <label htmlFor="version">
        Version <strong>{version}</strong> of {latest}
        {version === latest && ' (latest)'}
      </label>
      <input
        id="version"
        type="range"
        min={0}
        max={latest}
        value={version}
        onChange={(event) => {
          const next = Number(event.target.value);
          onChange((world) => ({ tables: world.tables.map((entry) => viewVersion(entry, next)) }));
        }}
      />
      <p className="note">Simulated clock: {formatDate(table.now)}</p>
    </div>
  );
}

function SelectionDetails({ selection, world, onClose }: { selection: Selection | null; world: World; onClose: () => void }) {
  if (selection === null) return null;
  const table = world.tables.find(({ id }) => id === selection.tableId);
  if (!table) return null;
  const facts = tableFacts(table.state, table.viewVersion ?? undefined);
  if ('path' in selection) {
    const index = facts.files.findIndex((file) => file.path === selection.path);
    const file = facts.files[index];
    if (!file) return null;
    return (
      <Details title={`File ${index + 1}`} onClose={onClose}>
        <FileDetails file={file} now={table.now} />
      </Details>
    );
  }
  const commit = facts.commits.find(({ version }) => version === selection.version);
  const raw = table.state.log.find(({ version }) => version === selection.version);
  if (!commit || !raw) return null;
  return (
    <Details title={`Version ${commit.version}`} onClose={onClose}>
      <CommitDetails commit={commit} text={commitToText(raw)} />
    </Details>
  );
}
