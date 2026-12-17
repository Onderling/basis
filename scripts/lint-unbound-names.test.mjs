import { describe, it, expect } from 'vitest';
import { unboundNames, entryPoints, agentCoreFiles, AGENT_CORE_GLOBALS } from './lint-unbound-names.mjs';

describe('lint-unbound-names', () => {
  it('names what a module uses and nothing binds', () => {
    const src = `
      import { a } from './a.js';
      const b = 1;
      function c(d) { return d + e; }
      a(b, c, shareSomething({ x: 1 }));
      process.exit(0);
      console.log(new URL('x:y'), setTimeout);
    `;
    expect(unboundNames(src)).toEqual(['e', 'shareSomething']);
  });

  it('takes bindings from every form: destructuring, catch, class, top-level await', () => {
    const src = `
      const { p, q: [r] } = await load();
      class K {}
      try { p(r, new K()); } catch (err) { console.error(err); }
      for (const [k, v] of Object.entries({})) k(v);
      async function load() { return {}; }
    `;
    expect(unboundNames(src)).toEqual([]);
  });

  it('finds the Node entry points, the box shell among them', () => {
    expect(entryPoints()).toContain('apps/basis/bin/device-runner.mjs');
  });

  it('a body moved out of the agent file without its closure names: each one named', () => {
    const moved = `
      import { tombstonesOn } from './deviceTombstones.js';
      export function createRemoval({ registry }) {
        return async (data) => { await bounded(registry().lookup(data.id)); return keyEventsFromRail(keyRail, tombstonesOn); };
      }
    `;
    expect(unboundNames(moved, AGENT_CORE_GLOBALS)).toEqual(['bounded', 'keyEventsFromRail', 'keyRail']);
  });

  it('a name only asked `typeof` is a feature test and passes; read bare as well, it is named', () => {
    expect(unboundNames("export const web = typeof window !== 'undefined' && typeof indexedDB !== 'undefined';")).toEqual([]);
    expect(unboundNames("export const w = typeof window !== 'undefined' ? window : null;")).toEqual(['window']);
  });

  it('the agent core may read what every shell runtime has, and not a browser-only name', () => {
    expect(unboundNames('export const f = () => [fetch, __DEV__, Buffer, navigator, setTimeout];', AGENT_CORE_GLOBALS)).toEqual([]);
    expect(unboundNames('export const s = () => [status, open];', AGENT_CORE_GLOBALS)).toEqual(['open', 'status']);
  });

  it('lists the agent core\'s modules', () => {
    expect(agentCoreFiles()).toContain('apps/basis/src/core/agent/realAgent.js');
  });
});
