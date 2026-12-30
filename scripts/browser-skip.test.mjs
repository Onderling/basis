import { describe, it, expect } from 'vitest';
import { browserSkip, SKIP_PATHS } from './browser-skip.mjs';

describe('browser-skip: a pull request skips the browser shards only when no changed file can reach a shell', () => {
  it('skips when every changed file is on the list', () => {
    const v = browserSkip([
      'docs/architecture.md',
      'apps/basis/README.md',
      'apps/basis-mobile/src/screens/Home.js',
      'packages/core/test/agent.test.js',
      'apps/basis/test/v2/plus.test.mjs',
      '.changeset/quiet-owls.md',
    ]);
    expect(v.skip).toBe(true);
  });

  it('runs when one changed file is off the list, and names it', () => {
    const v = browserSkip(['docs/architecture.md', 'apps/basis/src/core/plus.js']);
    expect(v.skip).toBe(false);
    expect(v.runsFor).toEqual(['apps/basis/src/core/plus.js']);
  });

  it('runs for the paths the browser suite itself boots or imports', () => {
    for (const f of [
      'apps/basis/bin/device-runner.mjs',              // the -box specs boot the box
      'packages/relay/src/relay.js',                   // the relay project boots the relay
      'apps/basis/test/support/pairRealAgents.js',     // browser specs import the test support
      'apps/basis/test-browser/walk-plus.spec.js',     // the browser suite itself
      '.github/workflows/test.yml',                    // the workflow that decides
      'scripts/browser-skip.mjs',                      // this list
      'package.json',
    ]) {
      expect(browserSkip([f]).skip, f).toBe(false);
    }
  });

  it('runs when it cannot tell: no files, or a list GitHub cut off at 3000', () => {
    expect(browserSkip([]).skip).toBe(false);
    expect(browserSkip(Array.from({ length: 3000 }, (_, i) => `docs/n${i}.md`)).skip).toBe(false);
  });

  it('every entry says why the browser suite cannot reach it', () => {
    for (const p of SKIP_PATHS) expect(p.why.length, String(p.re)).toBeGreaterThan(20);
  });
});
