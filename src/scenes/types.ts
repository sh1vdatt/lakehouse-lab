import type { World } from './world';

export type Question = {
  readonly prompt: string;
  readonly options: readonly string[];
  /** Index of the right option. */
  readonly answer: number;
  readonly why: string;
};

/** Extra controls that a step can show. The UI draws them. The logic lives in `controls.ts`. */
export type StepControl = 'loads' | 'race' | 'parquet';

export type SceneStep = {
  readonly title: string;
  /** Paragraphs. A function can quote numbers from the engine. */
  readonly text: readonly string[] | ((world: World) => readonly string[]);
  /** The step is done once this has run. */
  readonly action?: {
    readonly label: string;
    readonly run: (world: World) => World;
    /** Shown after it has run. */
    readonly result?: (world: World) => readonly string[];
  };
  /** The step is done once this is answered, right or wrong. */
  readonly question?: Question;
  readonly control?: StepControl;
};

export type Scene = {
  readonly number: number;
  readonly title: string;
  readonly summary: string;
  /** What the fix costs. Every scene must have one. */
  readonly tradeOff: string;
  readonly start: () => World;
  readonly steps: readonly SceneStep[];
};
