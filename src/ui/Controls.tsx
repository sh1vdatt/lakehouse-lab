import type { SessionAction } from './session';

export function Controls({ onAction }: { onAction: (action: SessionAction) => void }) {
  return (
    <div className="controls" role="group" aria-label="Change the table">
      <button type="button" onClick={() => onAction('addBigFile')}>
        Add 1 big file
      </button>
      <button type="button" onClick={() => onAction('addTinyFiles')}>
        Add 20 tiny files
      </button>
      <button type="button" className="secondary" onClick={() => onAction('reset')}>
        Reset
      </button>
    </div>
  );
}
