/**
 * Remove everything from this device, on the phone's composition: the marker vault the launcher hands in reaches the
 * shared op through `buildMobileLocalBuiltins` (the same table the web mounts), and without it the op says "not here".
 * The order itself is pinned in basis's removeEverythingHere.test.js.
 */
import { describe, it, expect } from 'vitest';
import { buildMobileLocalBuiltins } from '../src/core/hostOps.js';
import { createInitialThreadState } from '../src/core/threadState.js';
import { markerVaultOver } from '../../basis/src/v2/enrolForgets.js';
import { readStartOverMark } from '../../basis/src/v2/startOver.js';

const t = (k) => `[${k}]`;
const memStorage = () => { const m = new Map(); return { m, getItem: async (k) => (m.has(k) ? m.get(k) : null), setItem: async (k, v) => { m.set(k, v); }, removeItem: async (k) => { m.delete(k); } }; };
const build = (removeEverythingDevice) => {
  const ref = { current: createInitialThreadState() };
  return buildMobileLocalBuiltins({
    threadStateRef: ref, setThreadState: (n) => { ref.current = typeof n === 'function' ? n(ref.current) : n; },
    agent: { identity: { chat: { pubKey: 'p', stableId: 's' }, host: { webid: 'https://a.example/profile/card#me' } } },
    catalogue: { opsById: new Map(), appOrigins: new Set(['basis']), appsById: new Map(), briefAggregations: () => [], searchAggregations: () => [] },
    callSkill: async () => ({ ok: false }), t, removeEverythingDevice,
  });
};

describe('remove everything from this device (phone)', () => {
  it('the handed-in marker vault takes the mark; the restart is asked', async () => {
    const vault = markerVaultOver(memStorage());
    const r = await build({ markerVault: vault })['remove-everything-here']({ confirmed: true });
    expect(r).toEqual({ ok: true, reloadRequired: true });
    expect(await readStartOverMark(vault)).toEqual({ stage: 'remove', fingerprint: null });
  });

  it('without a device the op says not here', async () => {
    const r = await build(null)['remove-everything-here']({ confirmed: true });
    expect(r).toMatchObject({ ok: false, code: 'not-here', error: '[circle.remove_everything.not_here]' });
  });
});
