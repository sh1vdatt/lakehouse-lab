import type { EngineEvent } from '../engine/types';
import { formatBytes, formatCount, formatMs, formatRows } from './format';

/** One plain line about what just happened. Screen readers get it from the status line. */
export function describeEvents(events: readonly EngineEvent[]): string {
  const commits = events.filter((event) => event.type === 'committed');
  // The start of a write is only news while the write is still open.
  const isOver = events.some(({ type }) => type === 'committed' || type === 'conflict' || type === 'writeCrashed');
  const parts = events.flatMap((event) => (isOver && event.type === 'writeStarted' ? [] : describe(event, commits.length)));
  if (commits.length > 1) {
    const added = commits.reduce((total, commit) => total + commit.addedPaths.length, 0);
    const first = commits[0]?.version ?? 0;
    const last = commits.at(-1)?.version ?? 0;
    parts.unshift(`Versions ${first} to ${last} committed. ${formatCount(added, 'file')} added.`);
  }
  return parts.join(' ');
}

function describe(event: EngineEvent, commits: number): string[] {
  switch (event.type) {
    case 'committed': {
      if (commits > 1) return [];
      const removed = event.removedPaths.length > 0 ? `, ${event.removedPaths.length.toLocaleString('en')} removed` : '';
      const late = event.commitsOvertaken > 0 ? ' Another commit got in first, without a conflict.' : '';
      return [`Version ${event.version} committed. ${formatCount(event.addedPaths.length, 'file')} added${removed}.${late}`];
    }
    case 'readCompleted': {
      const skipped = event.filesSkipped > 0 ? `, ${event.filesSkipped.toLocaleString('en')} skipped` : '';
      return [
        `Query on version ${event.version}: ${formatCount(event.filesScanned, 'file')} opened${skipped}, ${formatMs(event.cost.totalMs)} (simulated).`,
      ];
    }
    case 'nothingToOptimize':
      return ['Nothing to optimize, so no new version was made.'];
    case 'rowsChanged':
      return [`${event.operation} changed ${formatRows(event.rows)} and wrote ${formatBytes(event.bytesWritten)}.`];
    case 'nothingToChange':
      return ['No row matches, so no new version was made.'];
    case 'vacuumed':
      if (event.paths.length === 0) return ['VACUUM found nothing old enough to delete.'];
      return [
        `VACUUM ${event.dryRun ? 'would delete' : 'deleted'} ${formatCount(event.paths.length, 'file')} (${formatBytes(event.bytes)}).`,
      ];
    case 'writeStarted':
      return ['The files are in storage, but nothing is committed yet.'];
    case 'writeCrashed':
      return [`The job crashed. ${formatCount(event.paths.length, 'file')} left behind as orphans.`];
    case 'writeSkipped':
      return [`Write skipped: "${event.appId}" version ${event.version} or higher is already in the log.`];
    case 'conflict':
      return [`Conflict (${event.name}). ${event.message} The write failed.`];
    case 'error':
      return [event.message];
    // The commit or the query line already covers these.
    case 'fileWritten':
    case 'checkpointWritten':
    case 'optimized':
      return [];
  }
}
