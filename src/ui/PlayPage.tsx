import { useState } from 'react';
import { FREE_PLAY_TOOLS, TOOLS } from '../scenes/tools';
import type { Tool } from '../scenes/tools';
import { newTable, setBlockTimeTravel } from '../scenes/world';
import type { TableWorld, World } from '../scenes/world';
import { Stage } from './Stage';

const GROUPS: readonly Tool['group'][] = ['Load', 'Query', 'Maintain', 'Change', 'Time'];
const single = (table: TableWorld): World => ({ tables: [table] });

function ToolButtons({ onRun }: { onRun: (run: Tool['run']) => void }) {
  return (
    <div className="tools">
      {GROUPS.map((group) => {
        const own = FREE_PLAY_TOOLS.filter((id) => TOOLS[id].group === group);
        if (own.length === 0) return null;
        return (
          <div key={group} role="group" aria-label={group}>
            <h3>{group}</h3>
            {own.map((id) => (
              <button key={id} type="button" onClick={() => onRun(TOOLS[id].run)}>
                {TOOLS[id].label}
              </button>
            ))}
          </div>
        );
      })}
    </div>
  );
}

export function PlayPage() {
  const [hasVectors, setHasVectors] = useState(false);
  const [table, setTable] = useState(() => newTable('orders', 'orders'));
  const change = (update: (world: World) => World) => setTable((current) => update(single(current)).tables[0] ?? current);
  const reset = (deletionVectors: boolean) => {
    setHasVectors(deletionVectors);
    setTable((current) => ({ ...newTable('orders', 'orders', { deletionVectors }), batch: current.batch + 1 }));
  };
  return (
    <main className="page">
      <h1>Free play</h1>
      <div className="scene">
        <section className="step" aria-label="Controls">
          <p>Break the table, then fix it. Watch what each fix costs.</p>
          <ToolButtons onRun={(run) => setTable(run)} />
          <label className="switch">
            <input
              type="checkbox"
              checked={table.state.settings.blockTimeTravelPastRetention}
              onChange={(event) => setTable(setBlockTimeTravel(table, event.target.checked))}
            />
            Block versions older than the retention period. Delta 4.1+ and Databricks Runtime 18+ behave like this.
          </label>
          <label className="switch">
            <input type="checkbox" checked={hasVectors} onChange={(event) => reset(event.target.checked)} />
            Use deletion vectors. This starts a new table.
          </label>
          <button type="button" className="quiet" onClick={() => reset(hasVectors)}>
            Reset
          </button>
        </section>
        <Stage world={single(table)} onChange={change} />
      </div>
    </main>
  );
}
