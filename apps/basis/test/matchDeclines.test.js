/**
 * "NOT FOR ME" on a match: this post only, or stop matching on this label. Both are kept on this device and read by
 * the matcher; after a few "this post only" on one label the phone offers to make that driver quiet.
 */
import { describe, it, expect, vi } from 'vitest';
import { createDriver } from '@onderling/agent-registry';
import {
  createMatchDeclines, withoutDeclined, emptyDeclines, QUIET_OFFER_AFTER, notForMeChoices, sayNotForMe,
} from '../src/v2/matchDeclines.js';
import { notifyIfResonant, annotateResonantPosts } from '../src/core/handlers/driverMatchNotify.js';
import { tEn } from './support/bundleTranslator.js';

const memory = (start = null) => { let v = start; return { load: async () => v, save: async (n) => { v = n; }, peek: () => v }; };
const tagMatch = (key, words) => ({ key, kind: 'offering', score: 0.5, sharedTags: words, reason: { kind: 'tags', tags: words } });

describe('withoutDeclined — what the person said no to is not matched again', () => {
  it('a declined post matches nothing, another post is untouched', () => {
    const state = { ...emptyDeclines(), posts: ['p1'] };
    expect(withoutDeclined([tagMatch('fiets', ['fiets'])], 'p1', state)).toEqual([]);
    expect(withoutDeclined([tagMatch('fiets', ['fiets'])], 'p2', state)).toHaveLength(1);
  });

  it('a stopped label is left out of the reason; a match that rested on it alone is gone', () => {
    const state = { ...emptyDeclines(), labels: ['bicycle'] };
    expect(withoutDeclined([tagMatch('fiets', ['fiets'])], 'p2', state)).toEqual([]);
    const [kept] = withoutDeclined([tagMatch('klus', ['fiets', 'hamer'])], 'p2', state);
    expect(kept.sharedTags).toEqual(['hamer']);
    expect(kept.reason.tags).toEqual(['hamer']);
  });

  it('the label is stopped, whatever word names it (fiets, bike)', () => {
    const state = { ...emptyDeclines(), labels: ['bicycle'] };
    expect(withoutDeclined([tagMatch('a', ['bike'])], 'p2', state)).toEqual([]);
  });

  it('nothing kept = nothing filtered; a broken list is read as empty', () => {
    const m = [tagMatch('fiets', ['fiets'])];
    expect(withoutDeclined(m, 'p1', null)).toEqual(m);
    expect(withoutDeclined(m, 'p1', 'nonsense')).toEqual(m);
  });
});

describe('createMatchDeclines — the list on this device', () => {
  it('"this post only" is kept, once', async () => {
    const io = memory();
    const d = createMatchDeclines(io);
    await d.declinePost('p1', { words: ['fiets'], driverKey: 'fiets' });
    await d.declinePost('p1', { words: ['fiets'], driverKey: 'fiets' });
    expect((await d.read()).posts).toEqual(['p1']);
    expect((await d.read()).counts).toEqual({ bicycle: 1 });
  });

  it('after a few on one label it offers to make that driver quiet, once', async () => {
    const d = createMatchDeclines(memory());
    const answers = [];
    for (let i = 1; i <= QUIET_OFFER_AFTER + 1; i += 1) answers.push((await d.declinePost(`p${i}`, { words: ['fiets'], driverKey: 'fiets-key' })).offerQuiet);
    expect(answers.slice(0, QUIET_OFFER_AFTER - 1).every((a) => a === null)).toBe(true);
    expect(answers[QUIET_OFFER_AFTER - 1]).toEqual({ driverKey: 'fiets-key', label: 'bicycle', word: 'fiets' });
    expect(answers[QUIET_OFFER_AFTER]).toBeNull();
  });

  it('"stop matching on this label" keeps the label, and it can be taken back', async () => {
    const d = createMatchDeclines(memory());
    await d.stopLabel('fiets');
    await d.stopLabel('bike');
    expect((await d.read()).labels).toEqual(['bicycle']);
    await d.resumeLabel('bicycle');
    expect((await d.read()).labels).toEqual([]);
  });

  it('a store that cannot be read or written never throws', async () => {
    const d = createMatchDeclines({ load: async () => { throw new Error('locked'); }, save: async () => { throw new Error('locked'); } });
    expect(await d.read()).toEqual(emptyDeclines());
    expect((await d.declinePost('p1', { words: ['fiets'] })).offerQuiet).toBeNull();
  });
});

describe('the matcher reads the list', () => {
  const getDrivers = async () => ({ fiets: createDriver({ kind: 'offering', text: 'Fietsen maken', tags: ['fiets'] }) });
  const ask = { id: 'p1', type: 'request', text: 'Band lek', tags: ['fiets'] };

  it('a declined post is neither shown nor told', async () => {
    const getDeclines = async () => ({ ...emptyDeclines(), posts: ['p1'] });
    const notify = vi.fn();
    expect(await notifyIfResonant({ item: ask, getDrivers, notify, t: tEn, getDeclines })).toEqual({ notified: false, matches: [] });
    expect(notify).not.toHaveBeenCalled();
    const [shown] = await annotateResonantPosts({ posts: [ask], getDrivers, t: tEn, getDeclines });
    expect(shown.resonance).toBeUndefined();
  });

  it('a stopped label stops the match on every post', async () => {
    const getDeclines = async () => ({ ...emptyDeclines(), labels: ['bicycle'] });
    const [shown] = await annotateResonantPosts({ posts: [{ ...ask, id: 'p9' }], getDrivers, t: tEn, getDeclines });
    expect(shown.resonance).toBeUndefined();
  });

  it('a list that cannot be read leaves the match as it was', async () => {
    const [shown] = await annotateResonantPosts({ posts: [ask], getDrivers, t: tEn, getDeclines: async () => { throw new Error('locked'); } });
    expect(shown.resonance).toBeTruthy();
  });
});

describe('what a shell asks and stores under a matched post', () => {
  const post = (id) => ({ id, resonance: { reason: 'x', matches: [{ ...tagMatch('fiets-key', ['fiets', 'band']) }, tagMatch('klus', ['band'])] } });

  it('the choices: the post, and each label once, in the person\'s own word', () => {
    expect(notForMeChoices(post('p1'))).toEqual({ postId: 'p1', driverKey: 'fiets-key', kind: 'offering', words: ['fiets', 'band'] });
    expect(notForMeChoices({ id: 'p1' })).toBeNull();
  });

  it('a word stops the label; no word declines the post', async () => {
    const d = createMatchDeclines(memory());
    await sayNotForMe({ declines: d, post: post('p1'), word: 'fiets' });
    await sayNotForMe({ declines: d, post: post('p2') });
    expect(await d.read()).toMatchObject({ labels: ['bicycle'], posts: ['p2'] });
  });

  it('the quiet offer comes only for a driver that notifies', async () => {
    const run = async (modeOf) => {
      const d = createMatchDeclines(memory());
      let last = null;
      for (let i = 1; i <= QUIET_OFFER_AFTER; i += 1) last = await sayNotForMe({ declines: d, post: post(`p${i}`), modeOf });
      return last.offerQuiet;
    };
    expect(await run(() => 'notify')).toMatchObject({ driverKey: 'fiets-key', word: 'fiets' });
    expect(await run(() => 'quiet')).toBeNull();
  });
});
