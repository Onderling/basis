/**
 * PRESENCE, ONE ROUND AT A TIME. A phone that joined a circle of 20 ran 21 presence rounds side by side, and its join
 * sheet stood on "connecting" for 14 s, 12 of them for an announcement that waits for every member.
 */
import { describe, it, expect, vi } from 'vitest';
import { createPresenceRounds } from '../../src/v2/presenceRounds.js';
import { makeCircleReachable } from '../../src/v2/householdRosterPairing.js';

const gate = () => { let open; const p = new Promise((r) => { open = r; }); return { p, open }; };
const settle = async () => { for (let i = 0; i < 30; i += 1) await Promise.resolve(); };

describe('presence rounds', () => {
  it('21 asks while one round runs make one round more, over every circle asked for meanwhile', async () => {
    const first = gate(); const rounds = []; let side = 0; let most = 0;
    const ask = createPresenceRounds({
      register: async (ids) => { rounds.push(ids); side += 1; most = Math.max(most, side); if (rounds.length === 1) await first.p; side -= 1; return ['a']; },
      announce: async () => {},
    });
    const one = ask(['x']);
    await settle();
    const rest = Array.from({ length: 21 }, (_, i) => ask([`c${i % 3}`]));
    await settle();
    expect(rounds).toEqual([['x']]);
    first.open();
    await Promise.all([one, ...rest]);
    expect(rounds).toEqual([['x'], ['c0', 'c1', 'c2']]);
    expect(most).toBe(1);
  });

  it('an ask made while a round runs gets a round that started after it', async () => {
    const first = gate(); let relayIsNew = false; const saw = [];
    const ask = createPresenceRounds({ register: async () => { saw.push(relayIsNew); if (saw.length === 1) await first.p; return null; }, announce: async () => {} });
    const one = ask(); await settle();
    relayIsNew = true;
    let done = false; const two = ask().then(() => { done = true; });
    await settle(); expect(done).toBe(false);
    first.open(); await Promise.all([one, two]);
    expect(saw).toEqual([false, true]);
  });

  it('a slow announce keeps no registration waiting, runs once at a time, and only after its own registration', async () => {
    const slow = gate(); const did = [];
    const ask = createPresenceRounds({
      register: async (ids) => { did.push(`register ${ids}`); return [...ids]; },
      announce: async (ids) => { did.push(`announce ${ids}`); if (ids[0] === 'a') await slow.p; },
    });
    const a = ask(['a']); await settle();
    const registered = vi.fn(); const b = ask(['b'], { onRegistered: registered }); const c = ask(['c']);
    await settle();
    expect(registered).toHaveBeenCalledTimes(1);
    expect(did).toEqual(['register a', 'announce a', 'register b', 'register c']);
    slow.open(); await Promise.all([a, b, c]);
    expect(did.at(-1)).toBe('announce b,c');
  });

  it('a round that fails fails for who asked, the next goes on; nothing registered is not announced; a failed announce is said', async () => {
    let n = 0; const announced = []; const said = [];
    const ask = createPresenceRounds({
      register: async () => { n += 1; if (n === 1) throw new Error('no'); return n === 2 ? null : ['a']; },
      announce: async (ids) => { announced.push(ids); throw new Error('nobody'); }, onWarn: (m, e) => said.push(e.message),
    });
    const one = ask(); const two = ask();
    await expect(one).rejects.toThrow('no');
    await two; expect(announced).toEqual([]);
    await ask(); expect(announced).toEqual([['a']]); expect(said).toEqual(['nobody']);
  });
});

describe('the join waits for the address, not for the announcement', () => {
  const agent = { callSkill: async () => ({ members: [] }), registerPeerAddress: () => {}, identity: { pubKey: 'me' } };
  it('closes once the address stands; the lanes are still asked after the announcement', async () => {
    const slow = gate(); const pulled = [];
    const registerCirclePresence = createPresenceRounds({ register: async (ids) => ids, announce: () => slow.p });
    const r = await makeCircleReachable({ agent, circleId: 'c', registerCirclePresence, pullLanes: async (c) => { pulled.push(c); } });
    expect(r.registered).toBe(true);
    await settle(); expect(pulled).toEqual([]);
    slow.open(); expect(await r.pulling).toBe(true); expect(pulled).toEqual(['c']);
  });
  it('a registration that fails is said, and the lanes are asked all the same', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {}); const pulled = [];
    const r = await makeCircleReachable({ agent, circleId: 'c', registerCirclePresence: async () => { throw new Error('relay'); }, pullLanes: async (c) => { pulled.push(c); } });
    expect(r.registered).toBe(false); expect(warn).toHaveBeenCalled(); await r.pulling; expect(pulled).toEqual(['c']);
    warn.mockRestore();
  });
});
