import { describe, expect, it } from 'vitest';
import { commitFileName, replay } from '../src/engine/log';
import type { AddFile, DeletionVector, LogAction } from '../src/engine/types';

describe('replay with deletion vectors', () => {
  const vector = (id: string): DeletionVector => ({ storageType: 'u', pathOrInlineDv: id, offset: 1, sizeInBytes: 1, cardinality: 1 });
  const file = (dv?: string): AddFile => ({ path: 'a', partitionValues: {}, size: 1, modificationTime: 0, dataChange: true, ...(dv ? { deletionVector: vector(dv) } : {}) });
  const add = (dv?: string): LogAction => ({ add: file(dv) });
  const remove = (dv?: string): LogAction => ({ remove: { path: 'a', dataChange: true, ...(dv ? { deletionVector: vector(dv) } : {}) } });

  it.each([['remove first', false], ['add first', true]])('does not depend on order in a commit: %s', (_name, reversed) => {
    const second = [remove(), add('one')];
    const third = [remove('one'), add('two')];
    const log = [[add()], reversed ? second.toReversed() : second, reversed ? third.toReversed() : third].map((actions, version) => ({ version, fileName: commitFileName(version), actions }));
    expect(replay(log, 0)).toEqual([file()]);
    expect(replay(log, 1)).toEqual([file('one')]);
    expect(replay(log, 2)).toEqual([file('two')]);
  });
});
