import { describe, expect, it } from 'vitest';
import { planParquetRead, sampleParquetFile } from '../src/engine/parquet';
import { storageTotals } from '../src/engine/inspect';
import { CHALLENGES } from '../src/scenes/challenges';
import { race, RACE_WRITES, tableWithLoads } from '../src/scenes/controls';
import type { RaceWrite } from '../src/scenes/controls';
import { describeEvents } from '../src/scenes/describe';
import { isStepDone, reduceScene, startScene } from '../src/scenes/runner';
import type { SceneRun } from '../src/scenes/runner';
import { findScene, SCENES } from '../src/scenes/scenes';
import { FREE_PLAY_TOOLS, TOOLS } from '../src/scenes/tools';
import type { ToolId } from '../src/scenes/tools';
import type { Scene } from '../src/scenes/types';
import { newTable, tableAt } from '../src/scenes/world';
import type { TableWorld } from '../src/scenes/world';

/** Plays a scene with the right answers, and returns the state after each finished step. */
function play(scene: Scene): SceneRun[] {
  let run = startScene(scene);
  return scene.steps.map((step, index) => {
    if (index > 0) run = reduceScene(scene, run, { type: 'next' });
    expect(run.index).toBe(index);
    if (step.question) run = reduceScene(scene, run, { type: 'answer', option: step.question.answer });
    if (step.action) run = reduceScene(scene, run, { type: 'run' });
    expect(isStepDone(step, run)).toBe(true);
    return run;
  });
}
const playNumber = (number: number) => {
  const scene = findScene(number);
  if (!scene) throw new Error(`No scene ${number}`);
  const runs = play(scene);
  const text = runs.map((run, index) => {
    const step = scene.steps[index];
    const body = typeof step?.text === 'function' ? step.text(run.entries.at(-1) ?? run.world) : (step?.text ?? []);
    return [...body, ...(step?.action?.result?.(run.world) ?? [])].join(' ');
  });
  return { scene, runs, text, last: runs.at(-1)?.world ?? { tables: [] } };
};

describe('every scene', () => {
  it.each(SCENES.map((scene) => [scene.number, scene] as const))('scene %i can be played to the end, with real numbers', (number, scene) => {
    const { text } = playNumber(number);
    expect(scene.tradeOff.length).toBeGreaterThan(20);
    for (const paragraph of text) expect(paragraph).not.toMatch(/NaN|undefined|Infinity/);
    for (const step of scene.steps) {
      if (step.question) expect(step.question.options[step.question.answer]).toBeDefined();
    }
  });

  it.each(SCENES.map((scene) => [scene.number, scene] as const))('scene %i goes back to exactly where a step began', (_number, scene) => {
    const runs = play(scene);
    const last = runs.at(-1);
    if (!last) throw new Error('Empty scene');
    const back = reduceScene(scene, last, { type: 'back' });
    expect(back.index).toBe(last.index - 1);
    expect(back.world).toBe(runs.at(-2)?.entries.at(-1));
    expect(reduceScene(scene, last, { type: 'restart' })).toEqual(startScene(scene));
  });

  it('does not move on before a step is done, or past the ends', () => {
    const scene = findScene(3);
    if (!scene) throw new Error('No scene 3');
    const start = startScene(scene);
    expect(reduceScene(scene, start, { type: 'next' })).toBe(start);
    expect(reduceScene(scene, start, { type: 'back' })).toBe(start);
  });
});

describe('what the scenes claim', () => {
  it('scene 2: the reader sees nothing new until the commit', () => {
    const { runs } = playNumber(2);
    expect(tableAt(runs[1]?.world ?? { tables: [] }).read?.rows).toBe(500_000);
    expect(tableAt(runs[3]?.world ?? { tables: [] }).read?.rows).toBe(1_000_000);
  });

  it('scene 3: 260 ms against 5,221 ms, 20 times slower', () => {
    expect(playNumber(3).text[2]).toContain('260 ms against 5,221 ms: 20 times slower');
  });

  it('scene 4: 19 times faster, double the storage, pays off at the second query', () => {
    const { text } = playNumber(4);
    expect(text[2]).toContain('19 times faster');
    expect(text[3]).toContain('from 20.1 MB to 40.1 MB');
    expect(text[3]).toContain('from query number 2');
    expect(text[4]).toContain('no new version');
  });

  it('scene 5: works, deletes nothing, drops to half, then fails', () => {
    const { runs, text } = playNumber(5);
    expect(text[0]).toContain('500,000 rows');
    expect(tableAt(runs[1]?.world ?? { tables: [] }).state.vacuumed).toHaveLength(0);
    expect(text[2]).toContain('20.0 MB');
    expect(tableAt(runs[3]?.world ?? { tables: [] }).error).toContain('50 are gone');
  });

  it('scene 6: 0, then doubled, then exactly once, then silently dropped', () => {
    const rows = playNumber(6).runs.map((run) => tableAt(run.world).read?.rows);
    expect(rows.slice(1)).toEqual([0, 2_000_000, 1_000_000, 1_000_000]);
  });

  it('scene 8: 16, 1, 16 and 4 files', () => {
    const { runs, text } = playNumber(8);
    expect(runs.slice(0, 4).map((run) => tableAt(run.world).read?.filesScanned)).toEqual([16, 1, 16, 4]);
    expect(text[3]).toContain('Amount now opens 4');
    expect(text[4]).toContain('all 16 files');
  });

  it('scene 9: 20 MB against 1 KB, and both end up clean', () => {
    const { text, last } = playNumber(9);
    expect(text[0]).toContain('wrote 20.0 MB. The second wrote 1.0 KB');
    expect(last.tables.map((table) => storageTotals(table.state).otherBytes)).toEqual([0, 0]);
  });

  it('scene 1: more row groups help a search and hurt a full read', () => {
    const [few, many] = [sampleParquetFile(5), sampleParquetFile(50)];
    const one = { min: 420_000, max: 420_000 };
    const columns = ['order_id', 'order_date', 'amount'] as const;
    expect(planParquetRead(many, columns, one).ms).toBeLessThan(planParquetRead(few, columns, one).ms);
    expect(planParquetRead(many, columns, null).ms).toBeGreaterThan(planParquetRead(few, columns, null).ms);
    expect(planParquetRead(many, ['amount'], one)).toMatchObject({ rowGroupsRead: 1 });
    expect(planParquetRead(many, ['amount'], one).chunks.size).toBe(2);
  });
});

describe('two tables side by side', () => {
  it('a query without a filter leaves no filter on either table', () => {
    const scene = findScene(3);
    if (!scene) throw new Error('no scene 3');
    let run = startScene(scene);
    while (run.world.tables.some(({ read }) => read === null)) {
      const before = run;
      const step = scene.steps[run.index];
      if (step?.action) run = reduceScene(scene, run, { type: 'run' });
      if (step?.question) run = reduceScene(scene, run, { type: 'answer', option: 0 });
      if (run.world.tables.some(({ read }) => read === null)) run = reduceScene(scene, run, { type: 'next' });
      if (run === before) throw new Error('stuck');
    }
    expect(run.world.tables.map(({ filter }) => filter)).toEqual([null, null]);
  });
});

describe('controls', () => {
  it('more loads always make the query slower', () => {
    const times = [1, 10, 50, 100, 200, 500].map((count) => tableWithLoads('t', 't', count).read?.cost.totalMs ?? 0);
    expect(times).toEqual(times.toSorted((a, b) => a - b));
  });

  it('every pair of writers ends in a commit or a conflict', () => {
    const names = Object.keys(RACE_WRITES) as RaceWrite[];
    const lost = names.flatMap((first) => names.filter((second) => race(first, second).isConflict).map((second) => `${first} > ${second}`));
    expect(lost.filter((pair) => pair.endsWith('append'))).toEqual([]);
    expect(lost).toContain('append > deleteOne');
    expect(lost).toContain('deleteOne > deleteOther');
    expect(lost).toContain('optimize > optimize');
  });

  it('the status line of a race tells how it ended, not how it started', () => {
    expect(describeEvents(tableAt(race('append', 'deleteOne').world).events)).toBe(
      'Version 5 committed. 1 file added. Conflict (ConcurrentAppendException). Version 5 added files that this DELETE has not read. The write failed.',
    );
    const stillOpen = playNumber(2).runs.map(({ world }) => describeEvents(tableAt(world).events));
    expect(stillOpen).toContain('The files are in storage, but nothing is committed yet.');
  });

  it('every free play tool works in a row, and is described', () => {
    let table: TableWorld = newTable('t', 't');
    for (const id of FREE_PLAY_TOOLS) {
      table = TOOLS[id].run(table);
      expect(table.error).toBeNull();
      if (TOOLS[id].group !== 'Time') expect(describeEvents(table.events)).not.toBe('');
    }
  });
});

describe('challenges', () => {
  const run = (start: TableWorld, tools: readonly ToolId[]) => tools.reduce((table, id) => TOOLS[id].run(table), start);

  it.each(CHALLENGES.map((challenge) => [challenge.id, challenge] as const))('%s: unsolved at first, solvable, and the tempting fix fails', (_id, challenge) => {
    const solved = (tools: readonly ToolId[]) => challenge.goals(run(challenge.start(), tools)).every((goal) => goal.isMet);
    expect(solved([])).toBe(false);
    expect(solved(challenge.solution)).toBe(true);
    expect(solved(challenge.trap)).toBe(false);
    for (const id of [...challenge.solution, ...challenge.trap]) expect(challenge.tools).toContain(id);
  });
});
