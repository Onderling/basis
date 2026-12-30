// Which wire address a send may use: the default persona reads the device's whole book, a second persona only its own rows.
import { describe, it, expect } from 'vitest';
import { PeerGraph } from '@onderling/core';
import { createPeerAddressView } from '../../src/core/agent/peerAddressView.js';

const KEYS = { 'p-werk': 'werk-key', 'p-club': 'club-key' };

async function view(rows) {
  const graph = new PeerGraph();
  await graph.upsert({ pubKey: 'bo', transports: { relay: 'bo', nkn: 'nkn.learned' } });
  return createPeerAddressView({
    graph: () => graph,
    keptContactOf: async (id) => { const row = rows.find((r) => r.webid === id); return row ? { row } : null; },
    selfKeyOf: (pid) => KEYS[pid] ?? null,
    upsert: (rec) => graph.upsert(rec),
  });
}

describe('the peer address view', () => {
  it("the default persona's router gets the card's NKN address before the learned one", async () => {
    expect(await (await view([])).addressesOf('bo')).toEqual({ relay: 'bo', nkn: 'nkn.learned' });
    expect(await (await view([{ webid: 'bo', nknAddr: 'nkn.card', persona: 'default' }])).addressesOf('bo')).toEqual({ relay: 'bo', nkn: 'nkn.card' });
  });

  it('a second persona gets the address of a contact filed under it', async () => {
    const v = await view([{ webid: 'bo', nknAddr: 'nkn.card', persona: 'p-werk' }]);
    expect(await v.addressesForSelf('bo', 'werk-key')).toEqual({ nkn: 'nkn.card' });
  });

  it("a second persona never gets an address of another persona's contact, nor one only the device's graph knows", async () => {
    const nowhere = [
      ["another persona's row", [{ webid: 'bo', nknAddr: 'nkn.card', persona: 'p-club' }]],
      ["the default persona's row", [{ webid: 'bo', nknAddr: 'nkn.card', persona: 'default' }]],
      ['a row that names no persona', [{ webid: 'bo', nknAddr: 'nkn.card' }]],
      ["its own row without an address, while the graph has one", [{ webid: 'bo', persona: 'p-werk' }]],
      ['no row at all', []],
    ];
    for (const [what, rows] of nowhere) expect(await (await view(rows)).addressesForSelf('bo', 'werk-key'), what).toEqual({});
  });

  it('a persona this device does not run gets nothing', async () => {
    const v = await view([{ webid: 'bo', nknAddr: 'nkn.card', persona: 'p-gone' }]);
    expect(await v.addressesForSelf('bo', null)).toEqual({});
    expect(await v.addressesForSelf('bo', undefined)).toEqual({});
  });
});
