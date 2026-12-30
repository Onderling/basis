/** A device with no record on the row: what happens is the caller's to say, and never assumed. */
import { describe, it, expect } from 'vitest';
import { Bootstrap } from '@onderling/core';
import { deviceDelegationsOf } from '@onderling/agent-registry';
import { tombstonesOn, writeTombstones } from '../../src/core/agent/deviceTombstones.js';

const root = Bootstrap.create().bootstrap;
const entry = { agentId: 'default', properties: {} };
const mark = (absent) => tombstonesOn(entry, { root, pid: 'default', deviceIds: ['dev-1'], absent });

describe('a device with no record', () => {
  it('mint: the record is made, already revoked', () => {
    const row = mark('mint');
    expect([row.changed, row.was]).toEqual([true, { 'dev-1': 'absent' }]);
    expect(deviceDelegationsOf(row.entry)['dev-1'].revoked).toBe(true);
    expect(deviceDelegationsOf(entry), 'the row that was read is not changed').toEqual({});
  });
  it('leave: nothing is marked, and nothing is written', async () => {
    const row = mark('leave');
    expect([row.changed, row.was]).toEqual([false, { 'dev-1': 'absent' }]);
    const registry = { register: async () => { throw new Error('written'); } };
    expect(await writeTombstones(registry, row, (p) => p)).toBe(false);
  });
  it('not said: refused', () => {
    expect(() => mark(undefined)).toThrow(/absent/);
  });
});
