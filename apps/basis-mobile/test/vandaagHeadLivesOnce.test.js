// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * Today's head lives as long as the bundle: it is not rebuilt while Today is shown.
 *
 * The head (`createScreenHead`) refolds on a change only while it is SHOWN, and a head becomes shown when Today lands on
 * it. The phone built Today's head in an effect that also depended on `materializeVandaagNow`, a callback that gets a
 * new identity whenever its inputs move: on a phone walk (2026-12-06) the head was disposed and rebuilt eight times in
 * 48 seconds while Today stood on screen, every new one unshown, and nothing landed it again. So the restore hold's
 * change after a refused retire (the listener fired, the probe logged it) refolded nothing: the retire card came only
 * after leaving Today and coming back. A head reads through a ref to the current reader instead, and a new reader
 * invalidates it (a shown Today refolds).
 *
 * Read from source because the screen has no render harness: the effect that creates Today's head names only the
 * bundle and the event log as its dependencies.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = readFileSync(path.join(HERE, '..', 'src', 'screens', 'v2', 'CircleLauncherScreen.js'), 'utf8');

/** The dependency list of the effect that creates the head whose reader is `materializeVandaagNow`. */
function vandaagHeadDeps(src) {
  const create = src.search(/createScreenHead\(\{\s*materialize:[^\n]*materializeVandaagNow/);
  if (create < 0) return null;
  const close = src.slice(create).search(/\n {2}\}, \[([^\]]*)\]\);/);
  if (close < 0) return null;
  const m = src.slice(create + close).match(/\n {2}\}, \[([^\]]*)\]\);/);
  return m[1].split(',').map((s) => s.trim()).filter(Boolean);
}

describe("Today's head is built once per bundle, not per reader", () => {
  it('the effect that creates it depends on the bundle and the event log only', () => {
    const deps = vandaagHeadDeps(SRC);
    expect(deps, "Today's head creation was not found: the test reads the wrong shape").not.toBeNull();
    expect(deps.sort()).toEqual(['bundle', 'eventLog']);
  });
  it('a new reader invalidates the head instead of rebuilding it', () => {
    expect(SRC).toMatch(/useEffect\(\(\) => \{ vandaagHead\.current\?\.invalidate\(\); \}, \[materializeVandaagNow\]\);/);
  });
});
