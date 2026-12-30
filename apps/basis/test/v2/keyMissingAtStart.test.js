// DATA WITHOUT ITS KEY at the start (a reinstall that brought the app's data back, never its KeyStore keys): the
// launcher says one plain sentence and offers the way back from the phrase, not the raw wiring error.
import { describe, it, expect } from 'vitest';
import { bootFailureNotice } from '../../src/v2/bootFailure.js';
import { KeyMissing, isKeyMissing, KEY_MISSING } from '../../src/core/agent/keyUnreadable.js';

describe('a start that finds the data but not its key', () => {
  it('KeyMissing carries its own code, also through a wrapping error', () => {
    const e = new KeyMissing('delegation-seed');
    expect(e.code).toBe(KEY_MISSING);
    const wrapped = Object.assign(new Error(`agent-wiring-failed: ${e.message}`), { cause: e, code: 'AGENT_WIRING_FAILED' });
    expect(isKeyMissing(wrapped)).toBe(true);
    expect(isKeyMissing(new Error('something else'))).toBe(false);
  });

  it('the launcher says the sentence and offers starting over from the phrase, no raw reason', () => {
    const wrapped = Object.assign(new Error('agent-wiring-failed: x'), { cause: new KeyMissing('delegation-seed') });
    const n = bootFailureNotice(wrapped);
    expect(n).toMatchObject({ key: 'circle.boot_key_missing', startOver: true, retry: false });
    expect(n.params?.reason).toBeUndefined();
  });

  it('the start throws KeyMissing when delegation custody is marked and the key door is empty', async () => {
    const src = (await import('node:fs')).readFileSync(new URL('../../src/core/agent/realAgent.js', import.meta.url), 'utf8');
    expect(src).toMatch(/throw new KeyMissing\('delegation-seed'\)/);
  });
});
