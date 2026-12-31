import { describe, expect, it } from 'vitest';
import { load, tableWithLoads } from '../src/scenes/controls';
import { describeEvents } from '../src/scenes/describe';
import { isStepDone, reduceScene, startScene } from '../src/scenes/runner';
import type { SceneRun } from '../src/scenes/runner';
import { findScene, SCENES } from '../src/scenes/scenes';
import type { Scene } from '../src/scenes/types';
import { act, newTable, runQuery } from '../src/scenes/world';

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
  return { scene, runs, text };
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
  it('scene 3: 260 ms against 5,221 ms, 20 times slower', () => {
    expect(playNumber(3).text[2]).toContain('260 ms against 5,221 ms: 20 times slower');
  });
});

describe('controls', () => {
  it('more loads always make the query slower', () => {
    const times = [1, 10, 50, 100, 200, 500].map((count) => tableWithLoads('t', 't', count).read?.cost.totalMs ?? 0);
    expect(times).toEqual(times.toSorted((a, b) => a - b));
  });

  it('every action is described for the status line', () => {
    const loaded = act(newTable('t', 't'), load(100), load(100));
    expect(describeEvents(loaded.events)).toBe('Versions 1 to 2 committed. 2 files added.');
    expect(describeEvents(runQuery(loaded).events)).toMatch(/^Query on version 2: 2 files opened, \d+ ms \(simulated\)\.$/);
  });
});
