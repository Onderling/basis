// @reads-source: the setter pin reads every shell as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
import { describe, it, expect, vi } from 'vitest';
import { AsyncLocalStorage } from 'node:async_hooks';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createRosterReadCache, ROSTER_READ_OPS, setRosterReentryCheck, rosterReentryCheckSet } from '../../src/v2/rosterReadCache.js';

const tick = () => new Promise((r) => setTimeout(r, 0));

describe('rosterReadCache — one answer per (op, circle) per window', () => {
  it('six lanes asking for the same roster inside the window cost ONE read', async () => {
    let t = 1_000;
    const c = createRosterReadCache({ ttlMs: 5_000, now: () => t });
    const run = vi.fn(async () => ({ members: [{ webid: 'a' }] }));
    const answers = await Promise.all(Array.from({ length: 6 }, () =>
      c.read('listGroupMembers', { groupId: 'c1' }, run)));
    expect(run).toHaveBeenCalledTimes(1);
    for (const a of answers) expect(a.members[0].webid).toBe('a');
    t += 5_001;
    await c.read('listGroupMembers', { groupId: 'c1' }, run);
    expect(run).toHaveBeenCalledTimes(2);                  // the window is a window, not a memo
  });

  it('the spineless variant and the plain read are DIFFERENT answers (the verifier asks for a different shape)', async () => {
    const c = createRosterReadCache({ ttlMs: 5_000 });
    const run = vi.fn(async () => ({}));
    await c.read('listGroupMembers', { groupId: 'c1' }, run);
    await c.read('listGroupMembers', { groupId: 'c1', spineless: true }, run);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('a write through the waist forgets everything; a non-roster read forgets nothing', async () => {
    const c = createRosterReadCache({ ttlMs: 5_000 });
    const run = vi.fn(async () => ({}));
    await c.read('listGroupRoster', { groupId: 'c1' }, run);
    await c.read('listMyCircles', {}, run);
    for (const op of ['listFeed', 'getGroupRules', 'getCurrentMembershipCode', 'getMyProfile', 'listMyHandles']) c.afterWrite(op, 'c1');
    expect(c.size).toBe(2);
    c.afterWrite('addMember');
    expect(c.size).toBe(0);
    await c.read('listGroupRoster', { groupId: 'c1' }, run);
    expect(run).toHaveBeenCalledTimes(3);
  });

  it('a membership statement landing for ONE circle clears that circle (and the circle list), not the others', async () => {
    const c = createRosterReadCache({ ttlMs: 5_000 });
    const run = vi.fn(async () => ({}));
    await c.read('listGroupMembers', { groupId: 'c1' }, run);
    await c.read('listGroupMembers', { groupId: 'c2' }, run);
    await c.read('listMyCircles', {}, run);
    c.invalidate('c1');
    await c.read('listGroupMembers', { groupId: 'c1' }, run);   // re-read
    await c.read('listGroupMembers', { groupId: 'c2' }, run);   // served
    await c.read('listMyCircles', {}, run);                       // re-read
    expect(run).toHaveBeenCalledTimes(5);
  });

  it('a failed read is not served for the window', async () => {
    const c = createRosterReadCache({ ttlMs: 5_000 });
    let n = 0;
    const run = vi.fn(async () => { n += 1; if (n === 1) throw new Error('bus down'); return { ok: true }; });
    await expect(c.read('listGroupMembers', { groupId: 'c1' }, run)).rejects.toThrow('bus down');
    await tick();
    await expect(c.read('listGroupMembers', { groupId: 'c1' }, run)).resolves.toEqual({ ok: true });
  });

  it('ops outside the three reads pass straight through', async () => {
    const c = createRosterReadCache();
    const run = vi.fn(async () => 'x');
    await c.read('joinGroup', { groupId: 'c1' }, run);
    await c.read('joinGroup', { groupId: 'c1' }, run);
    expect(run).toHaveBeenCalledTimes(2);
    expect(ROSTER_READ_OPS).toEqual(['listGroupMembers', 'listGroupRoster', 'listMyCircles']);
  });
});

describe('a write that names one circle, and the circle list kept per circle', () => {
  /** A list over these circles as pinboard builds it: which circles each time, each circle's part kept. */
  const listOf = (c, folded, ids, self = 'me') => c.read('listMyCircles', {}, async () => {
    const out = [];
    for (const id of ids) out.push(await c.kept(id, self, async () => { folded.push(`${id}/${self}`); return { on: true }; }));
    return out.length;
  });

  it('an address, a redemption, the rules, a broadcast: their own circle goes, the others stay; without a circle, or any other write, everything goes', async () => {
    const run = vi.fn(async () => ({}));
    for (const op of ['recordCircleAddressAnnouncement', 'recordRemoteRedemption', 'recordGroupRulesUpdate', 'broadcastCircleMembership', 'broadcastCircleAddresses', 'broadcastCircleGovernance', 'broadcastCircleItems', 'broadcastCircleChatStatement', 'broadcastCircleKeyStatement']) {
      const c = createRosterReadCache({ ttlMs: 5_000 });
      const fill = async () => { for (const g of ['c1', 'c2']) await c.read('listGroupMembers', { groupId: g }, run); await c.read('listMyCircles', {}, run); };
      await fill(); c.afterWrite(op, 'c1');
      expect(c.size, `${op}: c2 stays`).toBe(1);
      await fill(); c.afterWrite(op);
      expect(c.size, `${op} naming no circle`).toBe(0);
      await fill(); c.afterWrite('setMemberRole', 'c1');
      expect(c.size, 'an op that is not on the list').toBe(0);
    }
  });

  it('after a change in one circle the list folds that one; a circle new on the list is folded, one gone is not asked', async () => {
    const c = createRosterReadCache({ ttlMs: 5_000 }); const folded = [];
    await listOf(c, folded, ['c1', 'c2', 'c3']);
    folded.length = 0; c.invalidate('c2');
    await listOf(c, folded, ['c1', 'c2', 'c3']);
    expect(folded).toEqual(['c2/me']);
    folded.length = 0; c.invalidate('c4');
    expect(await listOf(c, folded, ['c1', 'c4'])).toBe(2);
    expect(folded).toEqual(['c4/me']);
    folded.length = 0; c.invalidateAll();
    await listOf(c, folded, ['c1', 'c4']);
    expect(folded).toEqual(['c1/me', 'c4/me']);
  });

  it('each self has its own part', async () => {
    const c = createRosterReadCache({ ttlMs: 5_000 });
    expect(await c.kept('c1', 'me', async () => 'mine')).toBe('mine');
    expect(await c.kept('c1', 'persona', async () => 'the persona\'s')).toBe('the persona\'s');
    expect(await c.kept('c1', 'me', async () => 'again')).toBe('mine');
  });

  it('nothing to say yet, and a failure, are asked again', async () => {
    const c = createRosterReadCache({ ttlMs: 5_000 });
    expect(await c.kept('c1', 'me', async () => null)).toBe(null);
    await expect(c.kept('c1', 'me', async () => { throw new Error('no'); })).rejects.toThrow('no');
    expect(await c.kept('c1', 'me', async () => 'now')).toBe('now');
  });

  it('a part older than the window is built again, and a list is no younger than the oldest part in it', async () => {
    let t = 0; const c = createRosterReadCache({ ttlMs: 1_000, now: () => t }); const folded = [];
    await listOf(c, folded, ['c1', 'c2']);
    t = 900; c.invalidate('c2'); await listOf(c, folded, ['c1', 'c2']);       // c1's part is 900 old, c2's is new
    folded.length = 0; t = 1_100; await listOf(c, folded, ['c1', 'c2']);
    expect(folded, 'not served on to 1900 by standing in a younger list').toEqual(['c1/me']);
  });

  it('a change while a circle is being folded: that fold is not kept', async () => {
    const c = createRosterReadCache({ ttlMs: 5_000 }); let go; const slow = new Promise((r) => { go = r; });
    const first = c.kept('c1', 'me', async () => { await slow; return 'before'; });
    await tick(); c.invalidate('c1'); go();
    expect(await first).toBe('before');
    expect(await c.kept('c1', 'me', async () => 'after')).toBe('after');
  });
});

describe('a read in flight across an invalidation never keeps its answer', () => {
  const deferred = () => { let resolve; const p = new Promise((r) => { resolve = r; }); return { p, resolve }; };
  it('(a) a join lands while a read is in flight → the next read shows the new member', async () => {
    const cache = createRosterReadCache({ ttlMs: 30_000 });
    let members = ['ann'];
    const slow = deferred();
    const first = cache.read('listGroupMembers', { groupId: 'g' }, async () => { const snap = [...members]; await slow.p; return { members: snap }; });
    members = ['ann', 'bot'];          // the join lands…
    cache.invalidate('g');             // …and clears the circle's window
    slow.resolve();
    await first;
    const next = await cache.read('listGroupMembers', { groupId: 'g' }, async () => ({ members: [...members] }));
    expect(next.members, 'the next read served the pre-join answer').toEqual(['ann', 'bot']);
  });
  it('(b) an evict lands while a read is in flight → the next read does not show the removed member', async () => {
    const cache = createRosterReadCache({ ttlMs: 30_000 });
    let members = ['ann', 'bob'];
    const slow = deferred();
    const first = cache.read('listGroupMembers', { groupId: 'g' }, async () => { const snap = [...members]; await slow.p; return { members: snap }; });
    members = ['ann'];
    cache.invalidate('g');
    slow.resolve();
    await first;
    const next = await cache.read('listGroupMembers', { groupId: 'g' }, async () => ({ members: [...members] }));
    expect(next.members, 'a removed member is still on the next read').toEqual(['ann']);
  });
  it('(c) …and when the invalidation comes BEFORE the slow read settles but a SECOND read joins it first', async () => {
    const cache = createRosterReadCache({ ttlMs: 30_000 });
    let members = ['ann', 'bob'];
    const slow = deferred();
    const first = cache.read('listGroupMembers', { groupId: 'g' }, async () => { const snap = [...members]; await slow.p; return { members: snap }; });
    const joined = cache.read('listGroupMembers', { groupId: 'g' }, async () => ({ members: ['never-run'] }));
    members = ['ann'];
    cache.invalidate('g');
    slow.resolve();
    await Promise.all([first, joined]);
    const next = await cache.read('listGroupMembers', { groupId: 'g' }, async () => ({ members: [...members] }));
    expect(next.members).toEqual(['ann']);
  });
});

// A READ ASKED FROM INSIDE ITS OWN RUN waits on itself: the window hands it the read that is asking. Where the host can
// say which run a call is inside (an AsyncLocalStorage on node: the box, every test boot), the window refuses that read
// at once, by name, and counts it; a concurrent sibling is a different run and still shares the answer.
describe('rosterReadCache — a read from inside its own run is refused, never awaited', () => {
  const never = Symbol('never answered');
  const within = (p, ms = 200) => Promise.race([p, new Promise((r) => setTimeout(() => r(never), ms))]);

  it('the same read asked from inside its run is refused at once, counted, and told to the test check', async () => {
    const told = [];
    const setups = setRosterReentryCheck((key) => { told.push(key); });   // this test causes one on purpose: the setup's check comes back below
    const cache = createRosterReadCache({ context: new AsyncLocalStorage() });
    const outer = cache.read('listGroupMembers', { groupId: 'g' }, async () => {
      const inner = await within(cache.read('listGroupMembers', { groupId: 'g' }, async () => ({ members: ['inner'] })).catch((e) => e));
      return { members: ['ann'], inner };
    });
    const r = await within(outer);
    expect(r, 'the outer read never answered: it waited on itself').not.toBe(never);
    expect(r.inner).toBeInstanceOf(Error);
    expect(String(r.inner.message)).toMatch(/from inside its own run/);
    expect(cache.reentries).toBe(1);
    expect(told).toEqual(['listGroupMembers|g|']);
    setRosterReentryCheck(setups);
  });

  it('a task the run started and did not await, reading the same key after the run settled, is answered', async () => {
    // a timer or a kick started inside the run inherits its context; once that run has answered, nothing waits on itself
    const cache = createRosterReadCache({ context: new AsyncLocalStorage() });
    let later = null;
    const first = await cache.read('listGroupMembers', { groupId: 'g' }, async () => {
      later = new Promise((resolve) => setTimeout(() => resolve(cache.read('listGroupMembers', { groupId: 'g' }, async () => ({ members: ['again'] }))), 20));
      return { members: ['ann'] };
    });
    expect(first).toEqual({ members: ['ann'] });
    expect(await within(later), 'the later read was refused or never answered').toEqual({ members: ['ann'] });
    expect(cache.reentries).toBe(0);
  });

  it('a different read inside the run is answered (the spineless trail inside the full roster)', async () => {
    const cache = createRosterReadCache({ context: new AsyncLocalStorage() });
    const r = await within(cache.read('listGroupMembers', { groupId: 'g' }, async () => {
      const trail = await cache.read('listGroupMembers', { groupId: 'g', spineless: true }, async () => ({ members: ['trail'] }));
      return { members: trail.members };
    }));
    expect(r).toEqual({ members: ['trail'] });
    expect(cache.reentries).toBe(0);
  });

  it('concurrent siblings are not refused: they share the one run', async () => {
    const cache = createRosterReadCache({ context: new AsyncLocalStorage() });
    const run = vi.fn(async () => { await tick(); return { members: ['ann'] }; });
    const both = await Promise.all([cache.read('listGroupMembers', { groupId: 'g' }, run), cache.read('listGroupMembers', { groupId: 'g' }, run)]);
    expect(both).toEqual([{ members: ['ann'] }, { members: ['ann'] }]);
    expect(run).toHaveBeenCalledTimes(1);
    expect(cache.reentries).toBe(0);
  });

  it('a host that cannot say which run a call is inside (the phone, the web) shares as before', async () => {
    const cache = createRosterReadCache();
    const run = vi.fn(async () => ({ members: ['ann'] }));
    await cache.read('listGroupMembers', { groupId: 'g' }, run);
    await cache.read('listGroupMembers', { groupId: 'g' }, run);
    expect(run).toHaveBeenCalledTimes(1);
    expect(cache.reentries).toBe(0);
  });
});

describe('the test check on refused roster reads', () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
  it('the test setup set it', () => { expect(rosterReentryCheckSet()).toBe(true); });
  it('no file outside test/ calls the setter', () => {
    const offenders = [];
    const walk = (dir) => {
      for (const f of readdirSync(dir)) {
        const p = path.join(dir, f);
        if (f === 'node_modules' || f.startsWith('.') || f === 'test' || f === 'test-browser') continue;
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(m?js|jsx)$/.test(f) && /\bsetRosterReentryCheck\(/.test(readFileSync(p, 'utf8'))) offenders.push(path.relative(root, p));
      }
    };
    for (const d of ['src', 'web', 'bin', '../basis-mobile/src']) walk(path.join(root, d));
    expect(offenders.filter((f) => f !== 'src/v2/rosterReadCache.js')).toEqual([]);
  });
});
