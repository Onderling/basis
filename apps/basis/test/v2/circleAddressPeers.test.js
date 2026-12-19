/** The peer graph's records of circle addresses: marked when written or when a roster names them, gone with the circle. */
import { describe, it, expect } from 'vitest';
import { PeerGraph } from '@onderling/core';
import { createCircleAddressIndex } from '../../src/v2/peerSendGate.js';
import { createCircleAddressPeers } from '../../src/v2/circleAddressPeers.js';
import { listContacts } from '../../src/v2/contactsSource.js';

const row = (webid, ...circleAddresses) => ({ webid, circleAddress: circleAddresses[0], circleAddresses });
function setup() {
  const graph = new PeerGraph();
  const index = createCircleAddressIndex();
  const peers = createCircleAddressPeers({ graph: () => graph, lookup: (a) => index.lookup(a) });
  // no `identityOf` answer at all: the state after a leave, or after a restart
  const listed = async () => (await listContacts(graph, { identityOf: () => null })).map((r) => r.contactId).sort();
  const read = async (cid, members) => { index.recordRoster(cid, members); await peers.rosterRead(); };
  const leave = (cid) => peers.circleLeft(cid, index.forget(cid));
  return { graph, peers, listed, read, leave };
}
const sent = (pubKey) => ({ pubKey, transports: { relay: { address: pubKey } } });

describe('circle addresses in the peer graph', () => {
  it('a member who moved to another address: the old one is no contact, also when nobody can say whose it was', async () => {
    const { peers, listed, read } = setup();
    await read('c1', [row('bo', 'bo-old')]);
    await peers.upsert(sent('bo-old'));
    await read('c1', [row('bo', 'bo-new')]);   // the re-key
    await peers.upsert(sent('bo-new'));
    expect(await listed()).toEqual([]);
  });

  it('an address reached before the roster named it is marked at that read', async () => {
    const { peers, listed, read } = setup();
    await peers.upsert(sent('bo-c1'));
    expect(await listed()).toEqual(['bo-c1']);
    await read('c1', [row('bo', 'bo-c1')]);
    expect(await listed()).toEqual([]);
  });

  it('a leave removes that circle\'s addresses, the moved-off ones too, and a late send does not bring them back; people and other circles stay', async () => {
    const { graph, peers, read, leave, listed } = setup();
    await read('c1', [row('bo', 'bo-old')]);
    await peers.upsert(sent('bo-old'));
    await read('c1', [row('bo', 'bo-new')]);
    await read('c2', [row('bo', 'bo-c2')]);
    for (const a of ['bo-new', 'bo-c2', 'bo']) await peers.upsert(sent(a));
    await graph.upsert({ pubKey: 'wrote-first', lastSeen: 1 });
    await leave('c1');
    await peers.upsert(sent('bo-new'));
    expect((await graph.all()).map((p) => p.pubKey).sort()).toEqual(['bo', 'bo-c2', 'wrote-first']);
    expect(await listed()).toEqual(['bo', 'wrote-first']);
    await read('c1', [row('bo', 'bo-new')]);   // let in again
    await peers.upsert(sent('bo-new'));
    expect(await graph.get('bo-new')).toMatchObject({ circleAddressOf: 'c1' });
    expect(await listed()).toEqual(['bo', 'wrote-first']);
  });
});
