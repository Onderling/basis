/**
 * EVERY ACT PAINTS PENDING · DONE · FAILED, ONCE, FOR EVERY OP.
 *
 * The two-phone walk (sitting Part 2 §4): Save said nothing, a join showed nothing for 23 s, Accept made a post vanish
 * in silence. One wrapper around the waist knows when an act starts and how it ended; one strip paints `store.current`.
 */
import { describe, it, expect } from 'vitest';
import {
  createActState, wrapCallSkillWithActState, isActOp, actStateLine, actFailed,
  ACT_PENDING_DELAY_MS, ACT_DONE_SHOWN_MS, ACT_INTERACTION_WINDOW_MS, ACT_STATE_NONE, ACT_FAILED_HELD_MS,
} from '../../src/v2/actState.js';
import { allManifests } from '../../src/v2/manifestSources.js';
import { basisManifest } from '../../src/index.js';
import { pinboardManifest } from '../../../pinboard/manifest.js';

const t = (k, p = {}) => (Object.keys(p).length ? `${k}(${Object.entries(p).map(([a, b]) => `${a}=${b}`).join(',')})` : k);

/** A clock + timer queue a test drives by hand. */
function fakeTimers() {
  let now = 1000; const q = [];
  return {
    now: () => now,
    setTimer: (fn, ms) => { const h = { at: now + ms, fn }; q.push(h); return h; },
    clearTimer: (h) => { const i = q.indexOf(h); if (i >= 0) q.splice(i, 1); },
    advance: (ms) => { now += ms; for (const h of [...q].sort((a, b) => a.at - b.at)) { if (h.at <= now) { q.splice(q.indexOf(h), 1); h.fn(); } } },
  };
}
const MANIFESTS = {
  basis: basisManifest,
  lists: { operations: [{ id: 'addToList', verb: 'add' }, { id: 'listLists', verb: 'list' }, { id: 'editEntry', verb: 'edit' }, { id: 'peek', verb: 'glance' }, { id: 'undoIt', verb: 'undo' }], domainVerbs: { glance: 'read', undo: 'write' } },
};

describe('an op that is never a person\'s act (surfaces.actState: none)', () => {
  it('the real background writes a tap sets off: neither the strip nor the tap door; a real act still is', () => {
    const real = Object.fromEntries(allManifests().map((m) => [m.app, m]));
    expect(isActOp(real, 'household', 'markRead'), 'read marks, on opening a circle').toBe(false);
    expect(isActOp(real, 'pinboard', 'broadcastCircleKeyStatement'), 'the key fan-out after a circle is made').toBe(false);
    expect(isActOp(real, 'pinboard', 'setMyHandle')).toBe(true);
    expect(isActOp({ x: { operations: [{ id: 'bg', verb: 'add', surfaces: { actState: ACT_STATE_NONE } }] } }, 'x', 'bg')).toBe(false);
  });
});

describe('what counts as an act', () => {
  it('a writing atom (alias-aware) is; a read is not; a domain verb follows the manifest; an unknown op is no claim', () => {
    expect(isActOp(MANIFESTS, 'lists', 'addToList')).toBe(true);
    expect(isActOp(MANIFESTS, 'lists', 'editEntry'), 'edit is an alias of update').toBe(true);
    expect(isActOp(MANIFESTS, 'lists', 'listLists')).toBe(false);
    expect(isActOp(MANIFESTS, 'lists', 'peek'), 'domainVerbs: read').toBe(false);
    expect(isActOp(MANIFESTS, 'lists', 'undoIt'), 'domainVerbs: write').toBe(true);
    expect(isActOp(MANIFESTS, 'basis', 'help')).toBe(false);
    expect(isActOp(MANIFESTS, 'nobody', 'addToList')).toBe(false);
    expect(isActOp(() => MANIFESTS, 'lists', 'addToList'), 'a getter works too').toBe(true);
  });
  it('an op that declares its own bubble carries its state (surfaces.actState: bubble) stays quiet; the real two do', () => {
    expect(isActOp({ x: { operations: [{ id: 'fan', verb: 'share', surfaces: { actState: 'bubble' } }] } }, 'x', 'fan')).toBe(false);
    expect(isActOp({ x: { operations: [{ id: 'fan', verb: 'share', surfaces: {} }] } }, 'x', 'fan'), 'undeclared: the strip paints').toBe(true);
    expect(isActOp(MANIFESTS, 'basis', 'send-file'), 'the thread bubble carries the sent file\'s state').toBe(false);
    expect(isActOp({ pinboard: pinboardManifest }, 'pinboard', 'broadcastCircleChatStatement'), 'the circle bubble carries the message\'s state').toBe(false);
  });
  it('failure by the waist\'s conventions', () => {
    expect(actFailed({ ok: false })).toBe(true);
    expect(actFailed({ error: 'nee' })).toBe(true);
    expect(actFailed({ ok: true })).toBe(false);
    expect(actFailed(undefined)).toBe(false);
  });
});

describe('one act on the store', () => {
  it('pending paints only after the delay; done shows for a while and clears', async () => {
    const tm = fakeTimers();
    const store = createActState(tm);
    const seen = []; store.subscribe((c) => seen.push(c?.state ?? null));
    const token = store.begin({ appOrigin: 'lists', opId: 'addToList', args: {} });
    expect(store.current, 'nothing yet: a fast act never flickers').toBeNull();
    tm.advance(ACT_PENDING_DELAY_MS);
    expect(store.current?.state).toBe('pending');
    store.end(token, { result: { ok: true } });
    expect(store.current?.state).toBe('done');
    tm.advance(ACT_DONE_SHOWN_MS);
    expect(store.current).toBeNull();
    expect(seen).toEqual(['pending', 'done', null]);
  });
  it('an act that ends before the delay paints done without a pending flash; failed stays until the next act', () => {
    const tm = fakeTimers();
    const store = createActState(tm);
    const a = store.begin({ appOrigin: 'lists', opId: 'addToList' });
    tm.advance(50);
    store.end(a, { result: { ok: false, error: 'kapot' } });
    expect(store.current?.state).toBe('failed');
    tm.advance(ACT_DONE_SHOWN_MS * 10);
    expect(store.current?.state, 'failed does not clear by itself').toBe('failed');
    const b = store.begin({ appOrigin: 'lists', opId: 'addToList' });
    expect(store.current, 'a new act takes the strip').toBeNull();
    store.end(b, { result: {} });
    expect(store.current?.state).toBe('done');
  });
  it('a failed line gives way at the person\'s next touch once it has been readable; a touch right after keeps it', () => {
    // the phone walk: a failed note's line stayed on screen over Settings and Recovery, two taps later
    const tm = fakeTimers();
    const store = createActState(tm);
    const a = store.begin({ appOrigin: 'lists', opId: 'addToList' });
    store.end(a, { result: { ok: false, error: 'kapot' } });
    tm.advance(ACT_FAILED_HELD_MS - 1);
    store.noteInteraction();
    expect(store.current?.state, 'a touch while it is still being read keeps it').toBe('failed');
    tm.advance(1);
    store.noteInteraction();
    expect(store.current, 'the next touch after that (a tap on Settings) clears it').toBeNull();
  });
  it('a touch never clears a pending line', () => {
    const tm = fakeTimers();
    const store = createActState(tm);
    store.begin({ appOrigin: 'lists', opId: 'addToList' });
    tm.advance(ACT_PENDING_DELAY_MS + ACT_FAILED_HELD_MS);
    store.noteInteraction();
    expect(store.current?.state).toBe('pending');
  });
  it('only the newest act paints its end', () => {
    const tm = fakeTimers();
    const store = createActState(tm);
    const a = store.begin({ appOrigin: 'lists', opId: 'addToList' });
    const b = store.begin({ appOrigin: 'lists', opId: 'editEntry' });
    store.end(a, { error: new Error('late') });
    expect(store.current, 'the older act is forgotten').toBeNull();
    store.end(b, { result: {} });
    expect(store.current?.opId).toBe('editEntry');
  });
});

describe('the waist, wrapped', () => {
  const calls = [];
  const raw = async (o, id, args) => { calls.push([o, id]); if (id === 'editEntry') throw new Error('boom'); return { ok: true, id }; };
  it('an act the person just took is followed; a read, a background call and an unknown op pass through untouched', async () => {
    const tm = fakeTimers();
    const store = createActState(tm);
    const call = wrapCallSkillWithActState(raw, { store, manifestsByOrigin: MANIFESTS });
    expect(await call('lists', 'addToList', {}), 'no interaction: background').toEqual({ ok: true, id: 'addToList' });
    expect(store.current).toBeNull();
    store.noteInteraction();
    expect(await call('lists', 'listLists', {})).toEqual({ ok: true, id: 'listLists' });
    expect(store.current, 'a read paints nothing').toBeNull();
    const r = await call('lists', 'addToList', { text: 'melk' });
    expect(r).toEqual({ ok: true, id: 'addToList' });
    expect(store.current?.state).toBe('done');
    tm.advance(ACT_INTERACTION_WINDOW_MS + 1);
    await call('lists', 'addToList', {});
    expect(store.current?.state, 'the window closed: the earlier done still shows, no new act').toBe('done');
    expect(calls.length).toBe(4);
  });
  it('a throw is failed and still thrown to the caller', async () => {
    const store = createActState(fakeTimers());
    const call = wrapCallSkillWithActState(raw, { store, manifestsByOrigin: MANIFESTS });
    store.noteInteraction();
    await expect(call('lists', 'editEntry', {})).rejects.toThrow('boom');
    expect(store.current?.state).toBe('failed');
    expect(store.current?.error).toBe('boom');
  });
  it('the act it follows is a TAP: the call goes down with door tap; a door already named is kept; background and reads get none', async () => {
    const seen = [];
    const rawCtx = async (o, id, args, ctx) => { seen.push([id, ctx]); return { ok: true }; };
    const store = createActState(fakeTimers());
    const call = wrapCallSkillWithActState(rawCtx, { store, manifestsByOrigin: MANIFESTS });
    await call('lists', 'addToList', {});                       // no interaction: background
    store.noteInteraction();
    await call('lists', 'listLists', {});                       // a read the screen makes
    await call('lists', 'addToList', {});                       // the person's tap
    await call('lists', 'addToList', {}, { door: 'model', actAs: 'p1' });   // a turn names its own door
    await call('lists', 'addToList', {}, { actAs: 'p1' });      // a tap made as a persona keeps that
    expect(seen).toEqual([
      ['addToList', undefined],
      ['listLists', undefined],
      ['addToList', { door: 'tap' }],
      ['addToList', { door: 'model', actAs: 'p1' }],
      ['addToList', { actAs: 'p1', door: 'tap' }],
    ]);
  });
  it('without a store it is the same function', () => {
    expect(wrapCallSkillWithActState(raw, {})).toBe(raw);
  });
  it('an act the host follows by hand (a Save that is no op) needs no interaction window and keeps its result', async () => {
    const tm = fakeTimers();
    const store = createActState(tm);
    expect(await store.track({ opId: 'circle-settings-save' }, Promise.resolve({ saved: true }))).toEqual({ saved: true });
    expect(store.current).toEqual(expect.objectContaining({ state: 'done', opId: 'circle-settings-save' }));
    await expect(store.track({ opId: 'circle-settings-save' }, Promise.reject(new Error('disk')))).rejects.toThrow('disk');
    expect(store.current?.state).toBe('failed');
  });
  it('an act whose own surface says how it ended (endSaid: the help forward\'s answer bubble) shows only its pending line', async () => {
    const tm = fakeTimers();
    const store = createActState(tm);
    let done; const slow = new Promise((r) => { done = r; });
    const running = store.track({ opId: 'help-forward', endSaid: true }, slow);
    tm.advance(500);
    expect(store.current?.state).toBe('pending');
    done('answer');
    expect(await running).toBe('answer');
    expect(store.current).toBeNull();
    await expect(store.track({ opId: 'help-forward', endSaid: true }, Promise.reject(new Error('401')))).rejects.toThrow('401');
    expect(store.current).toBeNull();
  });
});

describe('the words', () => {
  it('pending and done are the generic lines; done takes the op family\'s own line when it has one', () => {
    expect(actStateLine({ state: 'pending' }, { t })).toEqual({ state: 'pending', text: 'circle.act.pending' });
    expect(actStateLine({ state: 'done', opId: 'nothingKnown', result: {} }, { t })).toEqual({ state: 'done', text: 'circle.act.done' });
    const done = actStateLine({ state: 'done', opId: 'addToList', args: { list: 'Boodschappen', text: 'melk' }, result: { ok: true, list: 'Boodschappen', entry: 'melk' } }, { t });
    expect(done.state).toBe('done');
    expect(done.text, 'the family line, not the generic word').not.toBe('circle.act.done');
  });
  it('a failure that carries its own words (errorKey) is said in them, never its code (a walk: "That did not work: admin-unreachable")', () => {
    const line = actStateLine({ state: 'failed', result: { ok: false, error: 'admin-unreachable', errorKey: 'circle.nearbyScreen.join_no_admin' } }, { t });
    expect(line.text).toBe('circle.nearbyScreen.join_no_admin');
    expect(line.text).not.toMatch(/admin-unreachable/);
  });
  it('failed names the error when there is one', () => {
    expect(actStateLine({ state: 'failed', error: 'kapot' }, { t }).text).toBe('circle.act.failed_with(error=kapot)');
    expect(actStateLine({ state: 'failed', result: { ok: false, error: 'nee' } }, { t }).text).toBe('circle.act.failed_with(error=nee)');
    expect(actStateLine({ state: 'failed' }, { t }).text).toBe('circle.act.failed');
    expect(actStateLine(null, { t })).toBeNull();
  });
});

describe('an act whose own surface says its failure', () => {
  // A walk (2026-12-21): a join that got no answer said so in the wizard, beside its Join button, and the act line above
  // it said "That did not work: admin-unreachable" (the code a join throws). The wizard is where that failure is told,
  // in words; the act line stays quiet for it rather than say it a second time, as a code.
  it('the join over the act-wrapped waist: the act line says nothing of the failure', async () => {
    const { finalSubmit } = await import('../../src/core/wizards/joinGroupState.js');
    const tm = fakeTimers();
    const store = createActState(tm);
    store.noteInteraction();
    const raw = async (_app, op) => (op === 'redeemMembershipCode' ? { error: 'invalid-or-expired-code' } : { ok: true });
    const callSkill = wrapCallSkillWithActState(raw, { store, manifestsByOrigin: MANIFESTS });
    const state = {
      invite: { kind: 'membershipCode', code: 'CODE123', groupId: 'g1', adminPeerAddr: 'admin-addr' },
      handle: 'bea', existingSelves: [], linkChoice: 'fresh',
    };
    await finalSubmit({ state, callSkill, sendPeerRedeem: async () => null });
    expect(state.submitErrorKey, 'the wizard says it').toBe('circle.nearbyScreen.join_no_admin');
    expect(store.current?.state, 'the act did end as failed').toBe('failed');
    expect(actStateLine(store.current, { t }), 'and the act line does not repeat it').toBeNull();
  });
  it('an act with no surface of its own still says its failure', () => {
    const tm = fakeTimers();
    const store = createActState(tm);
    const token = store.begin({ appOrigin: 'lists', opId: 'addToList', args: {} });
    store.end(token, { error: new Error('kapot') });
    expect(actStateLine(store.current, { t })?.text).toBe('circle.act.failed_with(error=kapot)');
  });
});
