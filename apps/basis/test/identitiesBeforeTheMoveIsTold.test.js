/**
 * WHO HEARS THAT AN ADDRESS MOVED FINDS ITS IDENTITY IN PLACE. After a circle root moved, the device registers its new
 * per-circle identities and then tells the listeners (a shell registers the new addresses on its relays). The
 * registration was not waited for, so a listener heard of addresses this device could not open anything at yet.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { EventLog } from '../src/eventLog.js';
import { bootRealAgentNode, createCircle, teardown } from './support/pairRealAgents.js';
import { createCircleRootMove } from '../src/core/agent/circleRootMove.js';

describe('a listener hears of a move', () => {
  let node = null;
  afterEach(async () => { vi.restoreAllMocks(); if (node) await teardown(node); node = null; });

  it('a re-key in two circles: at the moment it is told, each new address has its identity registered', async () => {
    node = await bootRealAgentNode('re-key', { agentOpts: { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), deviceLog: new EventLog({ initial: [], muted: [] }) } });
    const circles = [];
    for (const name of ['Thuis', 'Werk']) circles.push((await createCircle(node, { setId: () => {}, name })).groupId);
    const before = circles.map((c) => node.agent.circleAddressFor(c));
    const registered = (a) => Boolean(node.agent.sa.agent.security.selfIdentityFor(a));
    let heard = null;
    node.agent.onCircleRootMoved(({ circleIds }) => {
      heard ??= circles.map((c) => ({ told: circleIds.includes(c), address: node.agent.circleAddressFor(c), registered: registered(node.agent.circleAddressFor(c)) }));
    });
    const phrase = (await node.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    const r = await node.agent.callSkill('household', 'replaceDevice', { mnemonic: phrase, circleIds: circles });
    expect(r?.ok, JSON.stringify(r)).toBe(true);
    expect(heard?.map((h) => h.told), 'nobody was told of the move').toEqual([true, true]);
    expect(heard.map((h, i) => h.address !== before[i]), 'the addresses did not move').toEqual([true, true]);
    expect(heard.map((h) => h.registered), 'told before the identity was registered').toEqual([true, true]);
  }, 60_000);

  it('a circle whose identity cannot be registered is said, costs the others nothing, and throws nothing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const got = [];
    const move = createCircleRootMove({
      circleAddressFor: (c) => `address-${c}`, circleIdentityFor: (c) => ({ pubKey: `address-${c}` }),
      registerCircleSelf: (address) => { if (address === 'address-b') throw new Error('refused'); got.push(address); return true; },
    });
    await move.installIn(['a', 'b', 'c'], { tag: 'ceremony', when: 'after the re-key' });
    expect(got).toEqual(['address-a', 'address-c']);
    expect(warn.mock.calls.flat().join('\n')).toContain('[ceremony] no per-circle signing identity for b after the re-key: refused');
    const heard = [];
    move.onMoved(() => { throw new Error('a shell that fails'); });
    const stop = move.onMoved((m) => { heard.push(m); });
    await move.tell({ epoch: 2, circleIds: ['a'] });
    stop();
    await move.tell({ epoch: 3, circleIds: ['a'] });
    expect(heard).toEqual([{ epoch: 2, circleIds: ['a'] }]);
  });
});
