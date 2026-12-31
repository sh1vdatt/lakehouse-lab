import { useEffect, useReducer, useRef, useState } from 'react';
import { LOAD_COUNTS, tableWithLoads, TOTAL_ROWS } from '../scenes/controls';
import { formatCount, formatRows } from '../scenes/format';
import { currentStep, isStepDone, reduceScene, startScene } from '../scenes/runner';
import type { RunnerAction, SceneRun } from '../scenes/runner';
import { SCENES } from '../scenes/scenes';
import type { Question, Scene } from '../scenes/types';
import type { World } from '../scenes/world';
import { ParquetView } from './ParquetView';
import { Stage } from './Stage';

export function ScenePage({ scene }: { scene: Scene }) {
  const [run, dispatch] = useReducer((state: SceneRun, action: RunnerAction) => reduceScene(scene, state, action), scene, startScene);
  const step = currentStep(scene, run);
  const heading = useRef<HTMLHeadingElement>(null);
  const isFirstStep = useRef(true);
  const isLast = run.index === scene.steps.length - 1;
  const isDone = isStepDone(step, run);
  const text = typeof step.text === 'function' ? step.text(run.entries.at(-1) ?? run.world) : step.text;
  const nextScene = SCENES.find(({ number }) => number === scene.number + 1);
  // A question comes before its action, so nobody sees the answer first.
  const canRun = step.action !== undefined && !run.hasRun && (step.question === undefined || run.answer !== null);

  // Keyboard and screen reader users start each step at its heading.
  useEffect(() => {
    if (isFirstStep.current) isFirstStep.current = false;
    else heading.current?.focus();
  }, [run.index]);

  return (
    <main className="page">
      <h1>
        <span className="scene-number">Scene {scene.number}</span> {scene.title}
      </h1>
      <div className="scene">
        <section className="step" aria-label="Guide">
          <p className="note">
            Step {run.index + 1} of {scene.steps.length}
          </p>
          <h2 ref={heading} tabIndex={-1}>
            {step.title}
          </h2>
          {text.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
          {step.question && <QuestionBox key={run.index} question={step.question} answer={run.answer} onAnswer={(option) => dispatch({ type: 'answer', option })} />}
          {step.action && (
            <button type="button" className="primary" disabled={!canRun} onClick={() => dispatch({ type: 'run' })}>
              {step.action.label}
            </button>
          )}
          <div aria-live="polite">
            {run.hasRun && step.action?.result?.(run.world).map((paragraph) => (
              <p key={paragraph} className="result">
                {paragraph}
              </p>
            ))}
          </div>
          {step.control === 'loads' && <LoadsControl onChange={(world) => dispatch({ type: 'change', change: () => world })} />}
          {isLast && isDone && (
            <p className="trade-off">
              <strong>The trade-off:</strong> {scene.tradeOff}
            </p>
          )}
          <div className="step-buttons">
            <button type="button" disabled={run.index === 0} onClick={() => dispatch({ type: 'back' })}>
              Back
            </button>
            {!isLast && (
              <button type="button" className={isDone ? 'primary' : ''} disabled={!isDone} onClick={() => dispatch({ type: 'next' })}>
                Next
              </button>
            )}
            {isLast && nextScene && (
              <a className="button primary" href={`#/scene/${nextScene.number}`}>
                Next: {nextScene.title}
              </a>
            )}
            {isLast && !nextScene && (
              <a className="button primary" href="#/play">
                Next: free play
              </a>
            )}
            <button type="button" className="quiet" disabled={run.index === 0 && !run.hasRun && run.answer === null} onClick={() => dispatch({ type: 'restart' })}>
              Restart
            </button>
          </div>
        </section>
        {step.control === 'parquet' ? <ParquetView /> : <Stage world={run.world} onChange={(change) => dispatch({ type: 'change', change })} />}
      </div>
    </main>
  );
}

function QuestionBox({ question, answer, onAnswer }: { question: Question; answer: number | null; onAnswer: (option: number) => void }) {
  return (
    <fieldset className="question">
      <legend>{question.prompt}</legend>
      {question.options.map((option, index) => {
        const isRight = answer !== null && index === question.answer;
        const isWrong = answer === index && index !== question.answer;
        return (
          <button
            key={option}
            type="button"
            className={isRight ? 'right' : isWrong ? 'wrong' : ''}
            aria-pressed={answer === index}
            aria-disabled={answer !== null}
            onClick={() => onAnswer(index)}
          >
            {isRight && '✓ '}
            {isWrong && '✗ '}
            {option}
          </button>
        );
      })}
      <p role="status">
        {answer !== null && (
          <>
            <strong>{answer === question.answer ? 'Right.' : `Not quite. It is: ${question.options[question.answer] ?? ''}.`}</strong> {question.why}
          </>
        )}
      </p>
    </fieldset>
  );
}

function LoadsControl({ onChange }: { onChange: (world: World) => void }) {
  const [index, setIndex] = useState(3);
  const count = LOAD_COUNTS[index] ?? 1;
  return (
    <div className="control">
      <label htmlFor="loads">
        <strong>{formatCount(count, 'load')}</strong> of {formatRows(TOTAL_ROWS / count)}
      </label>
      <input
        id="loads"
        type="range"
        min={0}
        max={LOAD_COUNTS.length - 1}
        value={index}
        aria-valuetext={formatCount(count, 'load')}
        onChange={(event) => {
          const next = Number(event.target.value);
          const loads = LOAD_COUNTS[next] ?? 1;
          setIndex(next);
          onChange({ tables: [tableWithLoads('one', 'One big load', 1), tableWithLoads('many', formatCount(loads, 'load'), loads)] });
        }}
      />
    </div>
  );
}
