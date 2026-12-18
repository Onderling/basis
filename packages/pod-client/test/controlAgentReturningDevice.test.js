/**
 * A DEVICE THAT COMES BACK. One that was rotated out without a ban and is granted again gets, when the caller says so
 * (`missed`), the versions since it last was a recipient: IN each version's recipients, so that a later ban finds it
 * there and a ban of somebody else leaves it there. In the key file and as key events alike. Without `missed` a grant
 * gives the current version only, as for a newcomer.
 */
import { describe, it, expect } from 'vitest';
import { createControlAgent } from '../src/sealing/controlAgent.js';
import { generateKeypair, readableGroupKeys, readKeyChain, makeOpener, collapseKeyEvents } from '../src/sealing/index.js';

async function circle() {
  let stored = null; const events = [];
  const agent = createControlAgent({
    sharing: { grant: async () => {}, revoke: async () => {} }, containerUri: 'https://pod/c/', groupId: 'g', controllerKey: generateKeypair(),
    keyStore: { read: async () => stored, write: async (r) => { stored = r; } }, keyEventLog: { append: async (e) => { events.push(e); } },
  });
  const [bea, box, lost] = [generateKeypair(), generateKeypair(), generateKeypair()];
  await agent.addMember({ webId: 'bea', publicKey: bea.publicKey });
  await agent.grantRecipient({ publicKey: box.publicKey });
  await agent.grantRecipient({ publicKey: lost.publicKey });
  const out = (k, policy) => agent.revokeRecipient({ publicKey: k.publicKey, policy });
  const opens = (k) => readableGroupKeys(stored, k.privateKey).map((x) => x.version).sort();
  const opensByLog = (k) => [...new Set(readKeyChain(events, { groupId: 'g', opener: makeOpener(k.privateKey) }).map((x) => x.version))].sort();
  return { agent, bea, box, lost, out, opens, opensByLog, events, key: () => stored };
}

describe('a device granted again after it was rotated out', () => {
  it('gets the versions it missed, in the file and in the log, also when a lost device was banned in between', async () => {
    const c = await circle();
    await c.out(c.box, 'graceful');                       // 2: without the box, the lost device still in it
    await c.out(c.lost, 'ban');                           // 3
    await c.agent.revokeRecipient({ publicKey: c.bea.publicKey, policy: 'graceful' });   // 4
    expect(c.opens(c.box)).toEqual([1]);
    await c.agent.grantRecipient({ publicKey: c.box.publicKey, missed: async () => true });
    expect(c.opens(c.box)).toEqual([1, 2, 3, 4]);
    expect(c.opensByLog(c.box)).toEqual([1, 2, 3, 4]);
    expect(c.opens(c.lost), 'the banned one got nothing back').toEqual([]);
    expect(c.opens(c.bea), 'the others keep what they had').toEqual([1, 2, 3]);
    expect(c.opensByLog(c.bea)).toEqual([1, 2, 3]);
  });

  it('already granted again by another call: the missed versions still come', async () => {
    const c = await circle();
    await c.out(c.box, 'graceful'); await c.out(c.lost, 'ban');
    await c.agent.grantRecipient({ publicKey: c.box.publicKey });
    expect(c.opens(c.box), 'a plain grant gives the current version only').toEqual([1, 3]);
    await c.agent.grantRecipient({ publicKey: c.box.publicKey, missed: async () => true });
    expect(c.opens(c.box)).toEqual([1, 2, 3]);
    const before = JSON.stringify(c.key());
    await c.agent.grantRecipient({ publicKey: c.box.publicKey, missed: async () => true });
    expect(JSON.stringify(c.key()), 'nothing more to give, nothing written').toBe(before);
  });

  it('banned LATER, it keeps none of them', async () => {
    const c = await circle();
    await c.out(c.box, 'graceful'); await c.out(c.lost, 'ban');
    await c.agent.grantRecipient({ publicKey: c.box.publicKey, missed: async () => true });
    await c.out(c.box, 'ban');
    expect(c.opens(c.box)).toEqual([]);
  });

  it('a ban of SOMEBODY ELSE afterwards leaves it what it got', async () => {
    const c = await circle();
    await c.out(c.box, 'graceful');                       // 2: the lost device in it, the box not
    await c.out(c.bea, 'graceful');                       // 3
    await c.agent.grantRecipient({ publicKey: c.box.publicKey, missed: async () => true });
    await c.out(c.lost, 'ban');                           // 4, and 1 to 3 sealed again without it
    expect(c.opens(c.box)).toEqual([1, 2, 3, 4]);
    expect(c.opens(c.lost)).toEqual([]);
  });

  it('one that never was a recipient gets the current version only, whatever the caller says', async () => {
    const c = await circle(); const late = generateKeypair();
    await c.out(c.lost, 'ban');
    await c.agent.grantRecipient({ publicKey: late.publicKey, missed: async () => true });
    expect(c.opens(late)).toEqual([2]);
  });

  it('two wraps of one key that each reach somebody the other does not are both kept, in either order; a smaller one goes', async () => {
    const wrap = (recipients, sealed) => ({ kind: 'group-key-event', groupId: 'g', version: 2, keyId: 'k', members: recipients.length, recipients, sealed });
    const one = wrap(['a', 'lost'], 's1'); const two = wrap(['a', 'box'], 's2'); const small = wrap(['a'], 's0');
    for (const order of [[one, two, small], [small, two, one], [two, small, one]]) {
      expect(collapseKeyEvents(order).map((e) => e.sealed)).toEqual(['s1', 's2']);
    }
  });
});
