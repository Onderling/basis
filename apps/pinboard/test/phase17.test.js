/**
 * Pinboard V1 — Phase 17 tests.
 *
 * Onboarding polish: getInviteQrPayload.
 */

import { describe, it, expect } from 'vitest';
import { AgentIdentity, InternalBus, InternalTransport, DataPart } from '@onderling/core';
import { VaultMemory } from '@onderling/vault';

import { createNeighbourhoodAgent } from '../src/index.js';
import { decodeInviteUri } from '@onderling/core';

const ANNE = 'https://id.example/anne';

async function callSkill(agent, skillId, args, fromWebid = ANNE) {
  const def = agent.skills.get(skillId);
  if (!def) throw new Error(`callSkill: no such skill: ${skillId}`);
  return def.handler({
    parts:    args === undefined ? [] : [DataPart(args)],
    from:     fromWebid,
    agent,
    envelope: null,
  });
}

async function buildAgent() {
  const id = await AgentIdentity.generate(new VaultMemory());
  const tx = new InternalTransport(new InternalBus(), id.pubKey);
  const bundle = await createNeighbourhoodAgent({
    identity: id, transport: tx,
    offeringMatch: { group: 'oosterpoort', localActor: ANNE, peers: [] },
    members:    [{ webid: ANNE }],
  });
  await bundle.offeringMatch.start();
  return bundle;
}

// ── getInviteQrPayload ───────────────────────────────────────────────────

describe('Pinboard V1 Phase 17 — getInviteQrPayload', () => {
  it('round-trips an invite through the shared invite code', async () => {
    const bundle = await buildAgent();
    const invite = { groupId: 'oosterpoort', adminPubKey: 'abc', nonce: 'xyz' };
    const r = await callSkill(bundle.agent, 'getInviteQrPayload', { invite });
    expect(r.payload).toMatch(/^onderling-invite:\/\//);
    expect(decodeInviteUri(r.payload)).toEqual(invite);
  });

  it('rejects missing invite', async () => {
    const bundle = await buildAgent();
    expect(await callSkill(bundle.agent, 'getInviteQrPayload', {}))
      .toEqual({ error: 'invite required' });
  });
});

