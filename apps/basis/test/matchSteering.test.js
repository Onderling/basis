/**
 * "Use for matching" steers what this phone does with a driver in a circle: off = it is not compared at all,
 * quiet = a match shows as a line under the post and never notifies, notify = it also notifies. The choice is the
 * persona's own, per circle; where they made none the kind's default holds (an offering notifies, a hobby is quiet).
 */
import { describe, it, expect, vi } from 'vitest';
import { createDriver, createDisclosurePolicy, setDisclosure } from '@onderling/agent-registry';
import { notifyIfResonant, annotateResonantPosts } from '../src/core/handlers/driverMatchNotify.js';
import { makeHandleCirclePost } from '../src/core/handlers/circlePost.js';
import { matchModesOf, setMatchMode } from '../src/v2/matchSteering.js';
import { tEn } from './support/bundleTranslator.js';

const C = 'circle-1';
const DRIVERS = {
  fiets:   createDriver({ kind: 'offering', text: 'Fietsen maken', tags: ['fiets'] }),
  schaken: createDriver({ kind: 'hobby', text: 'Schaken', tags: ['schaken'] }),
};
const getDrivers = async () => DRIVERS;
const ask = { id: 'p1', type: 'request', text: 'Band lek', tags: ['fiets'] };
const chessPost = { id: 'p2', type: 'announcement', text: 'Schaakavond', tags: ['schaken'] };

/** A waist over one persona's disclosure policy, as `agents:getProfileDisclosure` / `setProfileDisclosure` answer. */
const waist = (policy = createDisclosurePolicy()) => {
  const state = { policy };
  const callSkill = vi.fn(async (app, op, args) => {
    if (op === 'getProfileDisclosure') return { ok: true, disclosure: state.policy };
    if (op === 'setProfileDisclosure') { state.policy = setDisclosure(state.policy, args.contextId, args.key, { matchMode: args.matchMode }); return { ok: true }; }
    return { ok: false };
  });
  return { callSkill, state };
};

describe('matchModesOf — the persona\'s choice per driver in a circle, read on this phone', () => {
  it('the kind\'s default where nothing was chosen; the choice where one was', async () => {
    const { callSkill } = waist(setDisclosure(createDisclosurePolicy(), C, 'fiets', { matchMode: 'quiet' }));
    const modeOf = await matchModesOf({ callSkill, personaId: 'default', circleId: C });
    expect(modeOf('fiets', 'offering')).toBe('quiet');
    expect(modeOf('schaken', 'hobby')).toBe('quiet');
    expect(modeOf('other', 'offering')).toBe('notify');
    expect(callSkill).toHaveBeenCalledWith('agents', 'getProfileDisclosure', { id: 'default' });
  });

  it('a policy that cannot be read leaves the defaults, never "everything off" or a throw', async () => {
    const modeOf = await matchModesOf({ callSkill: async () => { throw new Error('boom'); }, personaId: 'default', circleId: C });
    expect(modeOf('fiets', 'offering')).toBe('notify');
  });

  it('setMatchMode writes the choice through the waist', async () => {
    const { callSkill, state } = waist();
    expect(await setMatchMode({ callSkill, personaId: 'p', circleId: C, key: 'fiets', mode: 'off' })).toEqual({ ok: true });
    expect(callSkill).toHaveBeenCalledWith('agents', 'setProfileDisclosure', { id: 'p', contextId: C, key: 'fiets', matchMode: 'off' });
    expect(state.policy.perContext[C].fiets).toMatchObject({ matchMode: 'off', matchable: false });
    expect(await setMatchMode({ callSkill, personaId: 'p', circleId: C, key: 'fiets', mode: 'loud' })).toEqual({ ok: false, reason: 'unknown-mode' });
  });
});

describe('what the phone does with a match follows the choice', () => {
  const modes = (m) => async () => (key, kind) => m[key] ?? (kind === 'hobby' ? 'quiet' : 'notify');

  it('notify: the post is marked and the person is told', async () => {
    const notify = vi.fn();
    const res = await notifyIfResonant({ item: ask, getDrivers, notify, t: tEn, getMatchModes: modes({}) });
    expect(res.notified).toBe(true);
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('quiet: the match is there for the line under the post, and nobody is told', async () => {
    const notify = vi.fn();
    const res = await notifyIfResonant({ item: ask, getDrivers, notify, t: tEn, getMatchModes: modes({ fiets: 'quiet' }) });
    expect(res).toMatchObject({ notified: false });
    expect(res.matches).toHaveLength(1);
    expect(notify).not.toHaveBeenCalled();
    const [shown] = await annotateResonantPosts({ posts: [ask], getDrivers, t: tEn, getMatchModes: modes({ fiets: 'quiet' }) });
    expect(shown.resonance.reason).toBe('you both name: fiets');
  });

  it('a hobby is quiet by default: shown under the post, never notified', async () => {
    const notify = vi.fn();
    expect((await notifyIfResonant({ item: chessPost, getDrivers, notify, t: tEn, getMatchModes: modes({}) })).notified).toBe(false);
    const [shown] = await annotateResonantPosts({ posts: [chessPost], getDrivers, t: tEn, getMatchModes: modes({}) });
    expect(shown.resonance).toBeTruthy();
  });

  it('off: the driver is not compared at all, neither told nor shown', async () => {
    const notify = vi.fn();
    const res = await notifyIfResonant({ item: ask, getDrivers, notify, t: tEn, getMatchModes: modes({ fiets: 'off' }) });
    expect(res).toEqual({ notified: false, matches: [] });
    const [shown] = await annotateResonantPosts({ posts: [ask], getDrivers, t: tEn, getMatchModes: modes({ fiets: 'off' }) });
    expect(shown.resonance).toBeUndefined();
  });

  it('with no modes handed in the kind\'s defaults hold (a nearby ask, outside any circle)', async () => {
    const notify = vi.fn();
    expect((await notifyIfResonant({ item: ask, getDrivers, notify, t: tEn })).notified).toBe(true);
    expect((await notifyIfResonant({ item: chessPost, getDrivers, notify: vi.fn(), t: tEn })).notified).toBe(false);
  });
});

describe('the post handler reads the choice of the self this device is in that circle', () => {
  it('a driver switched off for the circle the post came in is not matched; in another circle it is', async () => {
    const { callSkill } = waist(setDisclosure(createDisclosurePolicy(), C, 'fiets', { matchMode: 'off' }));
    const events = [];
    const skills = async (app, op, args) => (op === 'getProfileDrivers' ? { drivers: DRIVERS } : callSkill(app, op, args));
    const handler = makeHandleCirclePost({ callSkill: skills, publishEvent: (e) => events.push(e), t: tEn, logger: { info() {}, warn() {}, error() {} } });
    await handler('peer', { groupId: C, payload: { requestId: 'r1', type: 'request', text: 'Band lek', tags: ['fiets'], from: 'ann' } });
    expect(events.filter((e) => e.payload?.driverMatch)).toHaveLength(0);
    await handler('peer', { groupId: 'another-circle', payload: { requestId: 'r2', type: 'request', text: 'Band lek', tags: ['fiets'], from: 'ann' } });
    expect(events.filter((e) => e.payload?.driverMatch)).toHaveLength(1);
  });
});
