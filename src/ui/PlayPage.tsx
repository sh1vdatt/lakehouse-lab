import { useState } from 'react';
import { CHALLENGES } from '../scenes/challenges';
import type { Challenge } from '../scenes/challenges';
import { FREE_PLAY_TOOLS, TOOLS } from '../scenes/tools';
import type { Tool, ToolId } from '../scenes/tools';
import { newTable, setBlockTimeTravel } from '../scenes/world';
import type { TableWorld, World } from '../scenes/world';
import { Stage } from './Stage';

const GROUPS: readonly Tool['group'][] = ['Load', 'Query', 'Maintain', 'Change', 'Time'];
const single = (table: TableWorld): World => ({ tables: [table] });

function useSingleTable(start: () => TableWorld) {
  const [table, setTable] = useState(start);
  const change = (update: (world: World) => World) => setTable((current) => update(single(current)).tables[0] ?? current);
  return { table, setTable, change };
}

function ToolButtons({ tools, onRun }: { tools: readonly ToolId[]; onRun: (run: Tool['run']) => void }) {
  return (
    <div className="tools">
      {GROUPS.map((group) => {
        const own = tools.filter((id) => TOOLS[id].group === group);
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
  const { table, setTable, change } = useSingleTable(() => newTable('orders', 'orders'));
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
          <ToolButtons tools={FREE_PLAY_TOOLS} onRun={(run) => setTable(run)} />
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

export function ChallengesPage() {
  return (
    <main className="page narrow">
      <h1>Challenges</h1>
      <p>Four broken tables. Each has a goal and a limit, and at least one fix that looks right but is not.</p>
      <ul className="cards">
        {CHALLENGES.map((challenge) => (
          <li key={challenge.id}>
            <a href={`#/challenge/${challenge.id}`}>
              <strong>{challenge.title}</strong>
              <span>{challenge.story[0]}</span>
            </a>
          </li>
        ))}
      </ul>
    </main>
  );
}

export function ChallengePage({ challenge }: { challenge: Challenge }) {
  const { table, setTable, change } = useSingleTable(challenge.start);
  const [moves, setMoves] = useState(0);
  const goals = challenge.goals(table);
  const isSolved = goals.every((goal) => goal.isMet);
  return (
    <main className="page">
      <h1>
        <span className="scene-number">Challenge</span> {challenge.title}
      </h1>
      <div className="scene">
        <section className="step" aria-label="Challenge">
          {challenge.story.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
          <h2>Goals</h2>
          <ul className="goals">
            {goals.map((goal) => (
              <li key={goal.label} className={goal.isMet ? 'met' : ''}>
                <strong>
                  {goal.isMet ? '✓ Met: ' : '○ Not met: '}
                  {goal.label}
                </strong>
                <span>Now: {goal.now}</span>
              </li>
            ))}
          </ul>
          <p role="status" className={isSolved ? 'result' : ''}>
            {isSolved && (
              <>
                <strong>Solved in {moves === 1 ? '1 move' : `${moves} moves`}.</strong> {challenge.lesson}
              </>
            )}
          </p>
          <ToolButtons
            tools={challenge.tools}
            onRun={(run) => {
              setTable(run);
              setMoves(moves + 1);
            }}
          />
          <div className="step-buttons">
            <button
              type="button"
              className="quiet"
              onClick={() => {
                setTable({ ...challenge.start(), batch: table.batch + 1, events: [] });
                setMoves(0);
              }}
            >
              Start over
            </button>
            <a className="button" href="#/challenges">
              All challenges
            </a>
          </div>
        </section>
        <Stage world={single(table)} onChange={change} />
      </div>
    </main>
  );
}
