import type { FileFact } from '../engine/inspect';

const DAY_MS = 86_400_000;

export type FileKind = 'active' | 'removed' | 'later' | 'writing' | 'orphan' | 'gone' | 'missing';

/** `gone` was deleted by VACUUM. `missing` too, but this version still needs it. */
export function kindOf(file: FileFact): FileKind {
  if (!file.isGone) return file.state;
  return file.state === 'active' ? 'missing' : 'gone';
}

export const KIND_LABELS: Record<FileKind, string> = {
  active: 'Active',
  removed: 'Removed',
  later: 'Later',
  writing: 'No commit',
  orphan: 'Orphan',
  gone: 'Deleted',
  missing: 'Missing',
};

export function explainKind(file: FileFact, now: number, isImported: boolean): string {
  switch (kindOf(file)) {
    case 'active':
      return 'This version uses it.';
    case 'removed':
      if (isImported) return 'An older version used it. It may still be on disk. The log cannot tell.';
      return `This version does not use it. ${vacuumText(file, now)}`;
    case 'later':
      return 'A newer version added it. This version does not know it.';
    case 'writing':
      return 'A write is still running. Nobody can see this file before the commit.';
    case 'orphan':
      return `No commit ever mentioned it. Readers never see it. ${vacuumText(file, now)}`;
    case 'gone':
      return 'VACUUM deleted it.';
    case 'missing':
      return 'This version needs it, but VACUUM deleted it.';
  }
}

function vacuumText(file: FileFact, now: number): string {
  if (file.vacuumAfter === undefined) return '';
  const days = Math.ceil((file.vacuumAfter - now) / DAY_MS);
  return days > 0 ? `VACUUM may delete it in ${days} ${days === 1 ? 'day' : 'days'}.` : 'VACUUM may delete it now.';
}
