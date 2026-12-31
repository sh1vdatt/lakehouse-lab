import type { FileState } from '../engine/inspect';

export const STATE_LABELS: Record<FileState, string> = {
  active: 'Active',
  removed: 'Removed',
  orphan: 'Orphan',
};

export const STATE_TEXT: Record<FileState, string> = {
  active: 'The table uses it.',
  removed: 'The table no longer uses it, but it is still in storage.',
  orphan: 'No commit ever mentioned it. Readers never see it.',
};
