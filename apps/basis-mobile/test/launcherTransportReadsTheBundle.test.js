// THE WAKE SWITCH READS THE AGENT IT HAS, NOT THE ONE IT HAD AT MOUNT (2026-12-22, found walking push in the build).
// The launcher reads the device's transport settings (the wake switch among them) in a callback. With empty deps it
// kept the first render's `bundle`, which can be null at mount: the switch then drew OFF while the register said ON
// (measured on a Samsung: register true, the switch off). src/screens/** has no render tests; this pins the deps.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/screens/v2/CircleLauncherScreen.js', import.meta.url), 'utf8');

describe('the launcher reads the transport settings from the current bundle', () => {
  it('loadCircleTransport depends on bundle', () => {
    const start = src.indexOf('const loadCircleTransport = useCallback(');
    expect(start).toBeGreaterThan(-1);
    const body = src.slice(start, src.indexOf('useEffect(() => { loadCircleTransport(); }', start));
    expect(body).toMatch(/getParamValue\?\.\('wake\.nudges'\)/);
    expect(body.trimEnd()).toMatch(/\}, \[bundle\]\);$/);
  });
});
