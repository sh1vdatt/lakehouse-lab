import { Component, lazy, Suspense, useMemo, useState } from 'react';
import { tableFacts } from '../engine/inspect';
import { commitToText } from '../engine/log';
import { describeEvents } from '../scenes/describe';
import { formatDate } from '../scenes/format';
import { viewVersion } from '../scenes/world';
import type { TableWorld, World } from '../scenes/world';
import { CommitDetails, Details, FileDetails } from './Details';
import { FilesView } from './FilesView';
import { hasWebGl, useMediaQuery } from './hooks';
import { LogView } from './LogView';
import { CostExplanation, QueryCard, StorageMeter } from './Meters';

const Town = lazy(() => import('../city/Town'));

const TABS = ['Town', 'Files', 'Log'] as const;
export type Tab = (typeof TABS)[number];

// The choice stays while you move between scenes. Null means: decide by screen size.
let chosenTab: Tab | null = null;
function rememberTab(tab: Tab) {
  chosenTab = tab;
}

type Selection = { readonly tableId: string; readonly path: string } | { readonly tableId: string; readonly version: number };

type Props = {
  world: World;
  onChange: (change: (world: World) => World) => void;
  /** A real log: read-only, with values hidden unless `showValues` is on. */
  isImported?: boolean;
  showValues?: boolean;
};

export function Stage({ world, onChange, isImported = false, showValues = true }: Props) {
  const isWide = useMediaQuery('(min-width: 64rem)');
  const isSmallScreen = useMediaQuery('(max-width: 48rem)');
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const canDraw = hasWebGl();
  const [isTownBroken, setTownBroken] = useState(!canDraw);
  const [tab, setTab] = useState<Tab | null>(chosenTab);
  const [selection, setSelection] = useState<Selection | null>(null);

  const wanted = tab ?? (isWide ? 'Town' : 'Files');
  const current = isTownBroken && wanted === 'Town' ? 'Files' : wanted;
  const choose = (next: Tab) => {
    rememberTab(next);
    setTab(next);
  };

  const tables = useMemo(
    () => world.tables.map((table) => ({ table, facts: tableFacts(table.state, table.viewVersion ?? undefined) })),
    [world],
  );
  const townTables = useMemo(
    () =>
      tables.map(({ table, facts }) => {
        const marks = table.read !== null && !table.isReadStale && table.read.version === facts.version ? table.read : null;
        return {
          id: table.id,
          label: table.label,
          facts,
          events: table.events,
          batch: table.batch,
          opened: marks?.scannedPaths ?? [],
          skipped: marks?.skippedPaths ?? [],
        };
      }),
    [tables],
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
              disabled={name === 'Town' && isTownBroken}
              onClick={() => choose(name)}
              onKeyDown={(event) => {
                const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
                if (step === 0) return;
                const names = TABS.filter((entry) => entry !== 'Town' || !isTownBroken);
                const next = names[(names.indexOf(name) + step + names.length) % names.length];
                if (next === undefined) return;
                choose(next);
                document.getElementById(`tab-${next}`)?.focus();
              }}
            >
              {name}
            </button>
          ))}
        </div>
        {isTownBroken && (
          <p className="note">
            {canDraw ? 'The 3D town stopped. ' : 'The 3D town needs WebGL, which is not available here. '}
            Files and Log show everything.{' '}
            {canDraw && (
              <button type="button" className="link" onClick={() => setTownBroken(false)}>
                Try again
              </button>
            )}
          </p>
        )}

        <div id="stage-view" role="tabpanel" aria-labelledby={`tab-${current}`} className="view">
          {current === 'Town' && (
            <>
              <TownGuard onError={() => setTownBroken(true)}>
                <Suspense fallback={<p className="town-loading">Loading the town…</p>}>
                  <Town
                    tables={townTables}
                    selected={selection && 'path' in selection ? selection : null}
                    fitScale={isImported}
                    reducedMotion={reducedMotion}
                    isSmallScreen={isSmallScreen}
                    onSelectFile={(tableId, path) => setSelection({ tableId, path })}
                    onSelectVersion={(tableId, version) => setSelection({ tableId, version })}
                    onLost={() => setTownBroken(true)}
                  />
                </Suspense>
              </TownGuard>
              <TownLegend />
            </>
          )}
          {current !== 'Town' && (
            <div className={isPair ? 'pair' : undefined}>
              {tables.map(({ table, facts }) => {
                const own = selection?.tableId === table.id ? selection : null;
                const commit = own && 'version' in own ? facts.commits.find(({ version }) => version === own.version) : undefined;
                const marks = townTables.find(({ id }) => id === table.id);
                return (
                  <section key={table.id} aria-label={`${current}, ${table.label}`}>
                    {isPair && <h3>{table.label}</h3>}
                    {current === 'Files' ? (
                      <FilesView
                        facts={facts}
                        opened={new Set(marks?.opened)}
                        skipped={new Set(marks?.skipped)}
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
          )}
        </div>

        {tables.map(({ table }) => (
          <p key={table.id} className={table.error === null ? 'status' : 'status bad'} role="status">
            {statusText(table, isPair)}
          </p>
        ))}
        {tables.length === 1 && tables[0] && <Timeline table={tables[0].table} isImported={isImported} onChange={onChange} />}
        <SelectionDetails selection={selection} world={world} isImported={isImported} showValues={showValues} onClose={() => setSelection(null)} />
      </div>

      <div className="stage-side">
        {tables.map(({ table }) => (
          <QueryCard key={table.id} table={table} scaleMs={scaleMs} showTitle={isPair} />
        ))}
        <CostExplanation />
        {!isImported && tables.map(({ table, facts }) => <StorageMeter key={table.id} storage={facts.storage} scaleBytes={scaleBytes} label={isPair ? table.label : null} />)}
      </div>
    </div>
  );
}

function statusText(table: TableWorld, isPair: boolean): string {
  const text = table.error ?? describeEvents(table.events);
  return isPair && text !== '' ? `${table.label}: ${text}` : text;
}

function Timeline({ table, isImported, onChange }: { table: TableWorld; isImported: boolean; onChange: Props['onChange'] }) {
  const versions = table.state.log;
  const first = versions[0]?.version ?? 0;
  const latest = versions.at(-1)?.version ?? 0;
  const version = table.viewVersion ?? latest;
  if (latest === first) return null;
  return (
    <div className="timeline">
      <label htmlFor="version">
        Version <strong>{version}</strong> of {latest}
        {version === latest && ' (latest)'}
      </label>
      <input
        id="version"
        type="range"
        min={first}
        max={latest}
        value={version}
        onChange={(event) => {
          const next = Number(event.target.value);
          onChange((world) => ({ tables: world.tables.map((entry) => viewVersion(entry, next)) }));
        }}
      />
      {!isImported && <p className="note">Simulated clock: {formatDate(table.now)}</p>}
    </div>
  );
}

function SelectionDetails({ selection, world, isImported, showValues, onClose }: { selection: Selection | null; world: World; isImported: boolean; showValues: boolean; onClose: () => void }) {
  if (selection === null) return null;
  const table = world.tables.find(({ id }) => id === selection.tableId);
  if (!table) return null;
  const facts = tableFacts(table.state, table.viewVersion ?? undefined);
  if ('path' in selection) {
    const index = facts.files.findIndex((file) => file.path === selection.path);
    const file = facts.files[index];
    if (!file) return null;
    return (
      <Details title={`${file.isDeletionVector ? 'Deletion vector' : 'File'} ${index + 1}`} onClose={onClose}>
        <FileDetails file={file} now={table.now} isImported={isImported} showValues={showValues} />
      </Details>
    );
  }
  const commit = facts.commits.find(({ version }) => version === selection.version);
  const raw = table.state.log.find(({ version }) => version === selection.version);
  if (!commit || !raw) return null;
  return (
    <Details title={`Version ${commit.version}`} onClose={onClose}>
      <CommitDetails commit={commit} text={isImported ? null : commitToText(raw)} />
    </Details>
  );
}

function TownLegend() {
  return (
    <ul className="town-legend">
      <li><span className="key lit" aria-hidden="true" />Lit, with a roof: in this version</li>
      <li><span className="key dark" aria-hidden="true" />Dark, flat top: not in this version</li>
      <li><span className="key striped" aria-hidden="true" />Striped: orphan</li>
      <li><span className="key outline" aria-hidden="true" />Outline: deleted</li>
      <li>Posts on the pier are commits. Pavilions are checkpoints.</li>
    </ul>
  );
}

/** If the town fails to load or draw, the flat views take over. */
class TownGuard extends Component<{ onError: () => void; children: React.ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch() {
    this.props.onError();
  }
  override render() {
    return this.state.failed ? null : this.props.children;
  }
}
