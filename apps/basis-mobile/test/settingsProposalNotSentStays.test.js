// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * A settings proposal that was not sent keeps the screen, with the person's change on it.
 *
 * On a restored phone whose history in the circle had not answered, a member's "Propose →" was held: the strip said it
 * failed, and the screen closed anyway, so the switch they had turned was off again when they came back, without a
 * word. The web stays on `!sent.ok`; the phone now does the same. `src/screens/**` cannot be rendered under vitest, so
 * the flow is pinned as source text: the proposal's answer is read, and a refusal returns before the screen closes.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const src = readFileSync(fileURLToPath(new URL('../src/screens/v2/CircleSettingsScreen.js', import.meta.url)), 'utf8');

describe('a proposal not sent', () => {
  it('the phone reads the answer and stays on the settings screen when it is a refusal', () => {
    const at = src.indexOf('onProposePolicy?.(circleId, patch');
    expect(at).toBeGreaterThan(0);
    const after = src.slice(at - 40, at + 300);
    expect(after).toMatch(/const sent = await onProposePolicy\?\.\(/);
    expect(after).toMatch(/if \(sent && sent\.ok === false\) return;/);
  });
});
