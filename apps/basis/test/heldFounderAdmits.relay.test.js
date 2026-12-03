/**
 * A DEVICE ENROLLED BY PHRASE CAN FOUND A CIRCLE AND LET SOMEONE IN — over a real relay.
 *
 * A second device enrolled by typing the person's phrase (the box, the always-on machine) starts under the restore's
 * hold: it does not sign as an address that may have history until that history answered (restoreHold.js). A circle
 * it FOUNDS has no history before its own creation, so the hold must not cover it. Before the fix the creation passed
 * (the registry did not list the circle yet) and the founder's next statements, the newcomer's join and role, were held
 * for good: the newcomer was never admitted, and what they sent was parked and dropped (seen as a contact's reply that
 * reached neither of the person's devices, when the always-on device had made the pair circle).
 *
 *   1  Anna's phone; Anna's second device enrolled from her phrase, so its hold is on (nothing answers it here), and
 *      made her primary device, so an invite naming her reaches it
 *   2  the second device founds a circle and invites a newcomer: the newcomer is on the founder's roster by its join,
 *      and the hold is still on (the founding was exempt, not the device)
 *   3  the same with a RESTART between the founding and the invite: the hold remembers the founding in its own mark
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, createCircle, joinExistingCircle, bindCircleAddresses, until, teardown } from './support/pairRealAgents.js';
import { EventLog } from '../src/eventLog.js';

const log = () => new EventLog({ initial: [], muted: [] });

/** The founder's roster in `groupId` names `node` (the person's webid), and the founder's own lane holds the join. */
async function admitted(founder, node, groupId) {
  const rows = (await founder.agent.callSkill('pinboard', 'listGroupMembers', { groupId }))?.members ?? [];
  if (!rows.some((m) => m.webid === node.pubKey)) return null;
  const joins = (founder.agent.membershipRail?.storedStatements?.(groupId) ?? []).filter((x) => x?.body?.kind === 'join');
  return joins.length ? true : null;
}

describe('a device enrolled by phrase founds a circle and lets someone in', () => {
  let relay; let relayUrl; let phone; let second; let dir; let disk; let secondLog;
  const nodes = [];

  /** Boot the second device from its disk, as a shell starts: the vaults, the registry, the stores, the device log. */
  const bootSecond = async (label) => {
    const n = await bootRealAgentNode(label, { agentOpts: { ...disk, deviceLog: secondLog } });
    nodes.push(n);
    await connectNodesOverRelay([n], { relayUrl });
    return n;
  };

  /** A newcomer who has never spoken to Anna: a fresh node, so its first send to her says HI to the device that answers.
   *  (A peer that said HI to Anna's person address while it reached the phone skips it when the same address later
   *  reaches the second device, which then refuses it as an unknown sender: a separate matter, not this walk's.) */
  const newcomer = async (label) => {
    const n = await bootRealAgentNode(label, { agentOpts: { deviceLog: log() } });
    nodes.push(n);
    await connectNodesOverRelay([n], { relayUrl });
    return n;
  };

  beforeAll(async () => {
    relay = await startJourneyRelay();
    relayUrl = relay.url;
    phone = await bootRealAgentNode('phone', { agentOpts: { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), deviceLog: log() } });
    nodes.push(phone);
    await connectNodesOverRelay([phone], { relayUrl });

    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'held-founder-'));
    disk = {
      ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), hostVault: new VaultMemory(), registryBackend: createMemoryBackend(),
      pinboardPersistDb: { path: path.join(dir, 'pinboard-state.json') },
      householdPersistDb: { path: path.join(dir, 'household-state.json') },
    };
    secondLog = log();
    // the ceremony runs on the NEW device (the phrase is typed there, never sent), then it boots as Anna
    const pre = await bootRealAgentNode('second-pre', { agentOpts: { ...disk } });
    const phrase = (await phone.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    const enrolled = await pre.agent.callSkill('household', 'enrollDevice', { mnemonic: phrase, label: 'always-on' });
    expect(enrolled.ok, JSON.stringify(enrolled)).toBe(true);
    await teardown(pre);
    second = await bootSecond('second');
    expect(second.pubKey, 'the second device is not the same person').toBe(phone.pubKey);
    // the box as the person's primary device: an invite naming the person reaches IT (the relay hands the person address
    // to the primary), so the founder itself answers the redeem and signs the join, which is what the hold decides
    const claim = await second.agent.claimPrimaryDevice();
    expect(claim.ok, JSON.stringify(claim)).toBe(true);
    // (the phone learns the claim by the sibling carry; not waited for here)
    await new Promise((r) => setTimeout(r, 1000));   // the relay re-registration of the person address follows the claim
  }, 180_000);

  afterAll(async () => {
    await teardown(...nodes);
    await relay?.close?.();
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* a temp dir */ }
  });

  it('the second device starts under the restore\'s hold (the walk is only worth something if it does)', () => {
    expect(second.agent.restoreHeld(), JSON.stringify(second.agent.restoreHoldStatus())).toBe(true);
  });

  /** The second device founds `G`, a newcomer redeems an invite to it, and is on the founder's roster by its join. */
  async function inviteAndAdmit(G, label) {
    await bindCircleAddresses([second], G);   // the founder's per-circle address on the relay, as the shells register it after a create
    const joiner = await newcomer(label);
    const { joined } = await joinExistingCircle(second, joiner, { groupId: G, handle: label });
    expect(joined?.error ?? null, JSON.stringify(joined)).toBe(null);
    await bindCircleAddresses([second, joiner], G);
    expect(await until(() => admitted(second, joiner, G), { timeout: 20000, step: 200 }), `${label} never got onto the founder's roster`).toBe(true);
  }

  it('it founds a circle and lets a newcomer in, by the founder\'s own join', async () => {
    await createCircle(second, { groupId: 'held-founder-new', name: 'Nieuw' });
    await inviteAndAdmit('held-founder-new', 'dana');
    expect(second.agent.restoreHeld(), 'nothing here lifts the hold: the founding was exempt, not the device').toBe(true);
  }, 120_000);

  it('…also with a RESTART between the founding and the invite: the hold remembers the founding in its mark', async () => {
    const G = 'held-founder-restart';
    await createCircle(second, { groupId: G, name: 'Na herstart' });
    await new Promise((r) => setTimeout(r, 500));
    await teardown(second);
    nodes.splice(nodes.indexOf(second), 1);
    second = await bootSecond('second-again');
    expect(second.agent.restoreHeld(), 'the restart lifted the hold: this case proves nothing').toBe(true);
    expect(second.agent.restoreHoldStatus().founded, 'the founding was not kept in the hold\'s mark').toContain(G);
    await inviteAndAdmit(G, 'eve');
  }, 120_000);

  // An OLD circle (on the registry before this creation) stays held: the hold's own test pins that
  // (test/v2/restoreHold.test.js); here the enrolled device's registry lists none of the phone's circles at boot.
});
