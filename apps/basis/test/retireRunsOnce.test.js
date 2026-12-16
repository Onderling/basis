/**
 * A SECOND PRESS OF THE RETIRE STARTS NOTHING while the first still runs (a search that nobody answers takes minutes, and
 * a phone's back button closes the panel without stopping it): it gets the first one's answer. `thenSendKept` is what both
 * ceremonies that retire a device are registered through (realAgent `replaceDevice`, `revokeDevice`).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createAddressStanding } from '../src/v2/addressStanding.js';

const ask = (data) => ({ parts: [{ data }] });

describe('the retire runs once at a time', () => {
  it('pressed again while it runs: one run, one answer; another ask is its own; after the answer it runs again', async () => {
    const standing = createAddressStanding({ seeking: () => false, retired: async () => false, retireDue: () => false });
    let sent = 0;
    standing.sendWith(() => { sent += 1; });
    const runs = [];
    const act = standing.thenSendKept(({ parts }) => new Promise((resolve) => { runs.push({ data: parts[0].data, resolve }); }));
    const tick = () => new Promise((r) => { setTimeout(r, 0); });

    const first = act(ask({ mnemonic: 'a b c' }));
    await tick();
    const second = act(ask({ mnemonic: 'a b c' }));
    const other = act(ask({ mnemonic: 'x y z' }));
    await tick();
    expect(runs.map((r) => r.data.mnemonic), 'the second press started a run of its own').toEqual(['a b c', 'x y z']);
    runs[0].resolve('done'); runs[1].resolve('refused');
    expect(await Promise.all([first, second, other])).toEqual(['done', 'done', 'refused']);
    await tick();
    expect(sent, 'the kept lines are tried once per run').toBe(2);

    const later = act(ask({ mnemonic: 'a b c' }));
    await tick();
    expect(runs).toHaveLength(3);
    runs[2].resolve('again');
    expect(await later).toBe('again');
  });

  it('both ceremonies are registered through it', () => {
    const agent = readFileSync(new URL('../src/core/agent/realAgent.js', import.meta.url), 'utf8');
    for (const op of ['replaceDevice', 'revokeDevice']) expect(agent).toContain(`hostAgent.register('${op}', standing.thenSendKept(`);
  });
});
