// The one rule both shells follow when a person posts: the words stay theirs until the post lands. A refused post
// leaves them in the field and says why; a landed post clears it.
import { describe, it, expect } from 'vitest';
import { sendKeepingWords } from '../../src/v2/circlePinboardScope.js';
import { SEALED_KEY_NOT_READY } from '../../src/v2/keyEventStore.js';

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
});
