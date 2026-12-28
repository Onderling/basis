// Drivers match→notify (#5) — the on-device feed seam. Matches an incoming item against the user's
// private drivers locally and fires ONE explainable notification on a resonant match. Reuses
// matchProfileDrivers + injected getDrivers/notify; never throws on bad input; outreach is not automatic.
import { describe, it, expect, vi } from 'vitest';
import { tEn } from './support/bundleTranslator.js';   // the words are the locale's; these tests read the English ones
import { createDriver } from '@onderling/agent-registry';
import { evaluateItemForDrivers, notifyIfResonant, matchReasonText, annotateResonantPosts } from '../src/core/handlers/driverMatchNotify.js';

const DRIVERS = { sailing: createDriver({ kind: 'goal', text: 'learn to sail', tags: ['sailing', 'learning'] }) };
const getDrivers = async () => DRIVERS;

describe('driver match→notify seam (#5)', () => {
  it('evaluateItemForDrivers matches an item carrying a driverSignature', async () => {
    const item = { id: 'q1', type: 'offer', title: 'sailing buddies?', driverSignature: { tags: ['sailing'] } };
    const matches = await evaluateItemForDrivers({ item, getDrivers });
    expect(matches).toHaveLength(1);
    expect(matches[0].reason).toEqual({ kind: 'tags', tags: ['sailing'] });
  });

  it('evaluateItemForDrivers: no drivers / no item / thrown loader → [] (feed never breaks)', async () => {
    expect(await evaluateItemForDrivers({ item: { tags: ['x'] }, getDrivers: async () => ({}) })).toEqual([]);
    expect(await evaluateItemForDrivers({ item: null, getDrivers })).toEqual([]);
    expect(await evaluateItemForDrivers({ item: { tags: ['x'] }, getDrivers: async () => { throw new Error('boom'); } })).toEqual([]);
  });

  it('matchReasonText renders the explainable reason for both sources', () => {
    expect(matchReasonText({ reason: { kind: 'tags', tags: ['sailing', 'learning'] } }, tEn)).toBe('you both name: sailing, learning');
    expect(matchReasonText({ reason: { kind: 'llm', text: 'boating ≈ sailing' } }, tEn)).toBe('a model says: boating ≈ sailing');
  });

  it('notifyIfResonant fires ONE notification with the item ref + explainable reason on a match', async () => {
    const notify = vi.fn();
    const item = { id: 'q1', type: 'offer', title: 'anyone up for sailing lessons?', driverSignature: { tags: ['sailing'] } };
    const res = await notifyIfResonant({ t: tEn, item, getDrivers, notify });
    expect(res.notified).toBe(true);
    expect(res.matches).toHaveLength(1);
    expect(notify).toHaveBeenCalledTimes(1);
    const payload = notify.mock.calls[0][0];
    expect(payload.itemId).toBe('q1');
    expect(payload.topReason).toBe('you both name: sailing');
    expect(payload.message).toContain('sailing lessons');
    expect(payload.message).toContain('you both name: sailing');
  });

  it('notifyIfResonant: no match ⇒ no notification', async () => {
    const notify = vi.fn();
    const res = await notifyIfResonant({ t: tEn, item: { type: 'offer', tags: ['cooking'] }, getDrivers, notify });
    expect(res.notified).toBe(false);
    expect(notify).not.toHaveBeenCalled();
  });

  it('notifyIfResonant: a notify that throws does not break ingestion', async () => {
    const notify = vi.fn(() => { throw new Error('notify down'); });
    const item = { id: 'q1', type: 'offer', title: 'sail', driverSignature: { tags: ['sailing'] } };
    await expect(notifyIfResonant({ t: tEn, item, getDrivers, notify })).resolves.toMatchObject({ notified: true });
  });

  it('notifyIfResonant threads an injected judge for synonym matches, under the persona\'s yes', async () => {
    const notify = vi.fn();
    const judge = vi.fn(async () => ({ match: true, reason: 'boating is sailing' }));
    const item = { id: 'q2', type: 'offer', title: 'weekend boating', driverSignature: { tags: ['boating'] } };   // no tag overlap
    const res = await notifyIfResonant({ t: tEn, item, getDrivers, notify, judge, modelConsent: true });
    expect(res.notified).toBe(true);
    expect(notify.mock.calls[0][0].topReason).toBe('a model says: boating is sailing');
  });
});

describe('annotateResonantPosts (#5b)', () => {
  const drivers = { sailing: createDriver({ kind: 'goal', text: 'learn to sail', tags: ['sailing'] }) };
  const getDrivers = async () => drivers;

  it('flags matching posts with a resonance reason, leaves others untouched', async () => {
    const posts = [
      { id: 'p1', type: 'offer', text: 'sailing lessons?', skillTags: ['sailing'] },
      { id: 'p2', type: 'offer', text: 'cooking club', skillTags: ['cooking'] },
    ];
    const out = await annotateResonantPosts({ t: tEn, posts, getDrivers });
    expect(out[0].resonance).toEqual({ reason: 'you both name: sailing', matches: expect.any(Array) });
    expect(out[1].resonance).toBeUndefined();
  });

  it('no drivers ⇒ posts pass through unchanged', async () => {
    const posts = [{ id: 'p1', text: 'sailing', skillTags: ['sailing'] }];
    expect(await annotateResonantPosts({ t: tEn, posts, getDrivers: async () => ({}) })).toBe(posts);
  });

  it('matches on an explicit driverSignature nested under source (stored-item shape)', async () => {
    const posts = [{ id: 'p1', type: 'offer', text: 'weekend', source: { driverSignature: { tags: ['sailing'] } } }];
    const out = await annotateResonantPosts({ t: tEn, posts, getDrivers });
    expect(out[0].resonance?.reason).toBe('you both name: sailing');
  });
});

describe('the seam reads the post\'s intent: which things meet', () => {
  const mine = {
    lend: createDriver({ kind: 'offering', text: 'I lend my hammer', tags: ['hamer'] }),
    want: createDriver({ kind: 'desire', text: 'looking for a hammer', tags: ['hamer'] }),
    wood: createDriver({ kind: 'hobby', text: 'woodwork', tags: ['hamer'] }),
  };
  const drivers = async () => mine;
  const keysFor = async (item) => (await evaluateItemForDrivers({ item, getDrivers: drivers })).map((m) => m.key).sort();

  it('postSide: a stored request seeks, an offer or a lend offers, an announcement is a topic, an untyped item states none', async () => {
    const { postSide } = await import('../src/core/handlers/driverMatchNotify.js');
    expect(postSide({ type: 'request', kind: 'borrow' })).toBe('seeks');
    expect(postSide({ type: 'offer', kind: 'give' })).toBe('offers');
    expect(postSide({ type: 'offer', kind: 'lend' })).toBe('offers');
    expect(postSide({ type: 'post', postType: 'offer' })).toBe('offers');     // the agent's reply rows
    expect(postSide({ type: 'ask' })).toBe('seeks');                           // a shell's board row (the board word)
    expect(postSide({ type: 'lend' })).toBe('offers');
    expect(postSide({ source: { type: 'request' } })).toBe('seeks');
    expect(postSide({ type: 'announcement' })).toBe('topic');
    expect(postSide({ text: 'no type at all', tags: ['x'] })).toBeNull();
  });

  it('postSide on a board row reads the stored type it carries, not the badge word (which says ask for an untyped row)', async () => {
    const { postSide } = await import('../src/core/handlers/driverMatchNotify.js');
    // the row both shells build: `type` the badge (noticeboardIntentOf, 'ask' when the store said none), `postType` the stored one
    expect(postSide({ type: 'ask', postType: null }), 'an untyped stored row').toBeNull();
    expect(postSide({ type: 'ask', postType: 'announcement' })).toBe('topic');
    expect(postSide({ type: 'ask', postType: 'request' })).toBe('seeks');
    expect(postSide({ type: 'offer', postType: 'offer' })).toBe('offers');
  });

  it('an ask for a hammer meets my offering and my hobby, never my own wish for one (two seekers)', async () => {
    expect(await keysFor({ id: 'p1', type: 'request', kind: 'borrow', text: 'hamer te leen?', tags: ['hamer'] })).toEqual(['lend', 'wood']);
  });
  it('an offer of a hammer meets my wish and my hobby, never my own offering', async () => {
    expect(await keysFor({ id: 'p2', type: 'offer', kind: 'lend', text: 'hamer te leen', tags: ['hamer'] })).toEqual(['want', 'wood']);
  });
  it('the board marks the same posts the arriving path would (one reading of the side)', async () => {
    const posts = [{ id: 'a', type: 'ask', text: 'hamer?', skillTags: ['hamer'] }, { id: 'b', type: 'offer', text: 'hamer', skillTags: ['hamer'] }];
    const out = await annotateResonantPosts({ t: tEn, posts, getDrivers: async () => ({ want: mine.want }) });
    expect(out[0].resonance).toBeUndefined();
    expect(out[1].resonance.matches.map((m) => m.key)).toEqual(['want']);
  });

  it('a match on the category alone is worded as such and never notifies; the board still shows it', async () => {
    const getOffer = async () => ({ fiets: { kind: 'offering', text: 'Fietsen maken', tags: ['fiets'], categoryId: 'vervoer' } });
    const notify = vi.fn();
    const item = { id: 'p3', type: 'request', text: 'iemand?', categoryId: 'vervoer' };
    const res = await notifyIfResonant({ t: tEn, item, getDrivers: getOffer, notify });
    expect(res.matches).toHaveLength(1);
    expect(res.notified).toBe(false);
    expect(notify).not.toHaveBeenCalled();
    expect(matchReasonText(res.matches[0], tEn)).toBe('the same kind of help');
    const [shown] = await annotateResonantPosts({ t: tEn, posts: [item], getDrivers: getOffer });
    expect(shown.resonance.reason).toBe('the same kind of help');
  });
});

describe('a model answer without a usable reason is dropped, and the person is told unless they chose silence', () => {
  const hobby = { hobby: createDriver({ kind: 'hobby', text: 'woodwork', tags: ['hout'] }) };
  const post = { id: 'p9', type: 'request', text: 'carpentry evening', skillTags: ['timmeren'] };
  const reasonless = async () => ({ match: true, reason: '' });

  it('the board: no match, and a worded note under the post', async () => {
    const [shown] = await annotateResonantPosts({ t: tEn, posts: [post], getDrivers: async () => hobby, judge: reasonless, modelConsent: true });
    expect(shown.resonance).toBeUndefined();
    expect(shown.judgeNote).toBe(tEn('circle.match.judge_unusable'));
    const [quiet] = await annotateResonantPosts({ t: tEn, posts: [post], getDrivers: async () => hobby, judge: reasonless, modelConsent: true, dropSilently: async () => true });
    expect(quiet.judgeNote).toBeUndefined();
  });

  it('an arriving post: one notification that says the answer was left out, none when silent', async () => {
    const notify = vi.fn();
    const modes = async () => () => 'notify';
    const res = await notifyIfResonant({ t: tEn, item: post, getDrivers: async () => hobby, getMatchModes: modes, judge: reasonless, modelConsent: true, notify });
    expect(res.matches).toEqual([]);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0][0]).toMatchObject({ judgeUnusable: true, message: tEn('circle.match.judge_unusable_notify', { title: 'carpentry evening' }) });
    const silent = vi.fn();
    await notifyIfResonant({ t: tEn, item: post, getDrivers: async () => hobby, getMatchModes: modes, judge: reasonless, modelConsent: true, notify: silent, dropSilently: async () => true });
    expect(silent).not.toHaveBeenCalled();
  });

  it('the setting is read through the waist', async () => {
    const { judgeDropSilentlyOf, JUDGE_DROP_SILENTLY_KEY } = await import('../src/core/handlers/driverMatchNotify.js');
    const callSkill = vi.fn(async () => ({ value: true }));
    expect(await judgeDropSilentlyOf(callSkill)()).toBe(true);
    expect(callSkill).toHaveBeenCalledWith('params', 'get-param', { key: JUDGE_DROP_SILENTLY_KEY });
    expect(await judgeDropSilentlyOf(async () => { throw new Error('x'); })()).toBe(false);
  });

  it('an untyped post matches nobody on the board', async () => {
    const [shown] = await annotateResonantPosts({ t: tEn, posts: [{ id: 'u', text: 'hout', skillTags: ['hout'] }], getDrivers: async () => hobby });
    expect(shown.resonance).toBeUndefined();
  });
});
