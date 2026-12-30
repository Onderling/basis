// The one rule both shells follow when a person posts: the words stay theirs until the post lands. A refused post
// leaves them in the field and says why; a landed post clears it.
import { describe, it, expect } from 'vitest';
import { sendKeepingWords } from '../../src/v2/circlePinboardScope.js';
import { SEALED_KEY_NOT_READY } from '../../src/v2/keyEventStore.js';
import { RESTART_REQUIRED_CODE } from '../../src/v2/restartRequired.js';
import EN from '../../src/locales/circle.en.json' with { type: 'json' };
import NL from '../../src/locales/circle.nl.json' with { type: 'json' };

describe('sendKeepingWords', () => {
  it('a post that lands clears the words', async () => {
    expect(await sendKeepingWords(async () => ({ ok: true }))).toEqual({ landed: true, failureKey: null });
  });
  it("a post refused because the circle's key is not here yet keeps the words and says so", async () => {
    const out = await sendKeepingWords(async () => { throw new Error(SEALED_KEY_NOT_READY); });
    expect(out).toEqual({ landed: false, failureKey: 'circle.noticeboard.key_not_ready' });
  });
  it('any other refusal keeps the words too', async () => {
    const out = await sendKeepingWords(async () => { throw new Error('boom'); });
    expect(out).toEqual({ landed: false, failureKey: 'circle.noticeboard.post_failed' });
  });
  // The waist RETURNS its refusals instead of throwing them: a post it refuses must not count as landed.
  it("a post the circle's switches refuse (returned, not thrown) keeps the words and says the gate's reason", async () => {
    const out = await sendKeepingWords(async () => ({ ok: false, code: 'app-disabled', error: 'Dit staat uit in deze kring.', refusal: { code: 'app-disabled' } }));
    expect(out).toEqual({ landed: false, failureKey: 'circle.gate.appDisabled' });
    const denied = await sendKeepingWords(async () => ({ ok: false, code: 'capability-denied', error: 'x', refusal: { code: 'capability-denied' } }));
    expect(denied).toEqual({ landed: false, failureKey: 'circle.gate.capabilityDenied' });
  });
  it('a post refused because the app must start again (returned) keeps the words and says so', async () => {
    const out = await sendKeepingWords(async () => ({ ok: false, code: RESTART_REQUIRED_CODE, error: RESTART_REQUIRED_CODE, refusal: { code: RESTART_REQUIRED_CODE } }));
    expect(out).toEqual({ landed: false, failureKey: 'circle.restart_required.body' });
  });
  it('a returned ok:false of any other kind, or a returned error, keeps the words', async () => {
    expect(await sendKeepingWords(async () => ({ ok: false }))).toEqual({ landed: false, failureKey: 'circle.noticeboard.post_failed' });
    expect(await sendKeepingWords(async () => ({ error: 'nope' }))).toEqual({ landed: false, failureKey: 'circle.noticeboard.post_failed' });
    expect(await sendKeepingWords(async () => ({ ok: false, error: SEALED_KEY_NOT_READY }))).toEqual({ landed: false, failureKey: 'circle.noticeboard.key_not_ready' });
  });
  it('a result without ok, or nothing at all, still lands (a handler that returns no envelope)', async () => {
    expect(await sendKeepingWords(async () => ({ id: 'p1' }))).toEqual({ landed: true, failureKey: null });
    expect(await sendKeepingWords(async () => undefined)).toEqual({ landed: true, failureKey: null });
  });
  it('every key it can answer is in both locale files', () => {
    const has = (l, key) => key.split('.').slice(1).reduce((o, k) => (o == null ? o : o[k]), l) != null;
    for (const key of ['circle.noticeboard.post_failed', 'circle.noticeboard.key_not_ready', 'circle.noticeboard.media_unavailable', 'circle.gate.appDisabled', 'circle.gate.capabilityDenied', 'circle.restart_required.body']) {
      expect(has(EN, key), `en ${key}`).toBe(true);
      expect(has(NL, key), `nl ${key}`).toBe(true);
    }
  });
});
