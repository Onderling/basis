/**
 * A TAP NEVER WAITS FOR AN NKN START. The persona's NKN follower (`nknFollow.refresh()`) opens or closes a client, which
 * can take as long as the NKN network does. Twice an op awaited it (an invite's choice, then `setNknChoice`), so a
 * person's tap hung on a start that might never come; a re-key's root-moved listener did the same. The follower is
 * awaited only where the agent brings NKN up at connect (`bringNkn`); everywhere else it is started and left to run.
 * The agent source is read, since every caller lives in one file.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = readFileSync(path.resolve(HERE, '../../src/core/agent/realAgent.js'), 'utf8');

describe('the NKN follower is awaited only where NKN is brought up', () => {
  it('every `await nknFollow…refresh` sits inside bringNkn', () => {
    const start = SRC.indexOf('const bringNkn = async () => {');
    expect(start, 'bringNkn is where the agent brings NKN up').toBeGreaterThan(-1);
    // bringNkn's body ends at the first line closing it at its own indent
    const indent = SRC.slice(SRC.lastIndexOf('\n', start) + 1, start);
    const end = SRC.indexOf(`\n${indent}};`, start);
    expect(end).toBeGreaterThan(start);
    const outside = [];
    for (const m of SRC.matchAll(/await\s+nknFollow\??\.refresh\s*\(/g)) {
      if (m.index < start || m.index > end) outside.push(SRC.slice(0, m.index).split('\n').length);
    }
    expect(outside, `realAgent.js awaits the NKN follower outside bringNkn at line(s) ${outside.join(', ')}: start it and let it run (nknFollow?.refresh().catch(() => {}))`).toEqual([]);
  });

  it('no listener hands the follower back to an awaiting caller', () => {
    // `async () => { await nknFollow…` or `() => nknFollow…refresh()` as a listener body makes its caller wait
    expect(SRC).not.toMatch(/=>\s*\{?\s*(?:return\s+)?(?:await\s+)?nknFollow\??\.refresh\(\)\s*;?\s*\}?\s*\)/);
  });
});
