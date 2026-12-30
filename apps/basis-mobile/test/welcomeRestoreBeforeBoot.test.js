// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * A phrase restore from the WELCOME screen needs no restart stop, by construction: the boot waits until the welcome is
 * cleared, and the welcome's restore seeds the vault BEFORE it clears it. So the first agent this process ever composes
 * is already the restored person; there is no former self to stop (the stop after a restore from Settings exists
 * because that process booted as someone else first: restartRequired.js).
 *
 * That holds only while the order holds, and nothing else would fail if it changed: a boot that started before the
 * welcome was cleared would compose a throwaway self and then go on as it after the restore. RN cannot render under
 * Vitest, so this reads App.js.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const app = readFileSync(resolve(__dirname, '../App.js'), 'utf8');

describe('the welcome restore runs before the first boot', () => {
  it('the boot effect returns until the welcome is cleared, before it boots anything', () => {
    const gate = app.indexOf("if (firstRun !== 'dismissed') return;");
    const boot = app.indexOf("dlog.boot('booting agent bundle (App)')");
    expect(gate, 'the boot gate on the welcome').toBeGreaterThan(-1);
    expect(boot, 'the boot itself').toBeGreaterThan(-1);
    expect(gate, 'the gate comes first, in the same effect').toBeLessThan(boot);
    expect(app.slice(gate, boot)).not.toMatch(/useEffect\(/);
  });

  it('the welcome restore seeds the vault, then clears the welcome', () => {
    const start = app.indexOf('const submitMnemonic = useCallback(');
    expect(start).toBeGreaterThan(-1);
    const body = app.slice(start, app.indexOf('}, []);', start));
    const seed = body.indexOf('await restoreFromMnemonic(');
    const clear = body.indexOf("setFirstRun('dismissed')");
    expect(seed, 'the phrase is restored into the vault').toBeGreaterThan(-1);
    expect(clear, 'then the welcome is cleared, which lets the boot run').toBeGreaterThan(seed);
  });
});
