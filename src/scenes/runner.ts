import type { Scene, SceneStep } from './types';
import type { World } from './world';

// Moves through any scene. Back returns to exactly what the earlier step started with.

export type SceneRun = {
  readonly index: number;
  /** The world at the start of each step reached so far. */
  readonly entries: readonly World[];
  readonly world: World;
  readonly hasRun: boolean;
  readonly answer: number | null;
};

export type RunnerAction =
  | { readonly type: 'next' }
  | { readonly type: 'back' }
  | { readonly type: 'restart' }
  | { readonly type: 'run' }
  | { readonly type: 'answer'; readonly option: number }
  /** A view control changed the world, such as the time slider. */
  | { readonly type: 'change'; readonly change: (world: World) => World };

export function startScene(scene: Scene): SceneRun {
  return enter([], 0, scene.start());
}

function enter(earlier: readonly World[], index: number, world: World): SceneRun {
  return { index, entries: [...earlier, world], world, hasRun: false, answer: null };
}

export function currentStep(scene: Scene, run: SceneRun): SceneStep {
  const step = scene.steps[run.index];
  if (step === undefined) throw new Error(`Scene ${scene.number} has no step ${run.index}`);
  return step;
}

export function isStepDone(step: SceneStep, run: SceneRun): boolean {
  return (step.action === undefined || run.hasRun) && (step.question === undefined || run.answer !== null);
}

export function reduceScene(scene: Scene, run: SceneRun, action: RunnerAction): SceneRun {
  const step = currentStep(scene, run);
  switch (action.type) {
    case 'next':
      if (!isStepDone(step, run) || run.index >= scene.steps.length - 1) return run;
      return enter(run.entries, run.index + 1, run.world);
    case 'back': {
      const previous = run.entries[run.index - 1];
      if (previous === undefined) return run;
      return enter(run.entries.slice(0, run.index - 1), run.index - 1, previous);
    }
    case 'restart':
      return startScene(scene);
    case 'run':
      if (step.action === undefined || run.hasRun) return run;
      return { ...run, world: step.action.run(run.world), hasRun: true };
    case 'answer':
      return step.question === undefined || run.answer !== null ? run : { ...run, answer: action.option };
    case 'change':
      return { ...run, world: action.change(run.world) };
  }
}
