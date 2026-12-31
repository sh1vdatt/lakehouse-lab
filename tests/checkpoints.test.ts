import { describe, expect, it } from 'vitest';
import { loads, query, table } from './helpers';

describe('checkpoints', () => {
  const { state, events } = table({}, ...loads(100, 10));

  it('are written at every tenth version, but not at 0', () => {
    expect(state.checkpoints).toEqual([10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);
    expect(events.filter((event) => event.type === 'checkpointWritten')).toHaveLength(10);
  });

  it('follow the interval of the table, and record it as a property', () => {
    const other = table({ checkpointInterval: 3 }, ...loads(7, 10)).state;
    expect(other.checkpoints).toEqual([3, 6]);
    expect(other.log[0]?.actions).toContainEqual({
      metaData: expect.objectContaining({ configuration: { 'delta.checkpointInterval': '3' } }) as unknown,
    });
  });

  it.each([
    [0, null, 1],
    [9, null, 10],
    [10, 10, 0],
    [57, 50, 7],
    [100, 100, 0],
  ])('a reader of version %i starts at checkpoint %s and replays %i commits', (version, checkpointVersion, commitsReplayed) => {
    expect(query(state, { version })).toMatchObject({ checkpointVersion, commitsReplayed });
  });
});
