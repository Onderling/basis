/**
 * A3 / A5 (substrate-adoption) — storage-policy skills.
 *
 * V2 web functional design §4a/§4c. Four §II.2 policies on the
 * circle level: `none` (V1 parity default) / `shared` /
 * `personal` / `hybrid`.
 *
 * Covers:
 *   - createGroupV2 accepts `storagePolicy`; default is `none`.
 *   - shared + hybrid require `groupPodUri`.
 *   - getCircleStoragePolicy reads from pod-routing → rules-item → default.
 *   - setCircleStoragePolicy is admin-only and one-way (no downgrade).
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { founder } from './support/founding.js';
import { AgentIdentity, InternalBus, InternalTransport, DataPart } from '@onderling/core';
import { VaultMemory } from '@onderling/vault';
import { createNeighbourhoodAgent } from '../src/index.js';
import { attachSubstrateMirror }   from '../src/substrateMirror.js';

let ANNE = null;   // the founder's member key: a circle's id is minted from its founding (core foundingId.js)
const BOB   = 'https://id.example/bob';
let GROUP = null;   // minted for the admin's founding
let F = null;
const ID = {};   // each circle a test founds, minted
beforeAll(async () => { F = await founder(); ANNE = F.webid; GROUP = await F.mint(); ID['g-upgrade'] = await F.mint(); ID['g-locked'] = await F.mint(); });

async function makeBundle(actor = ANNE, memberSeed = [{ webid: ANNE, role: 'admin' }]) {
  const id = F.identity;   // the founder's key signs its creation
  const tx = new InternalTransport(new InternalBus(), id.pubKey);
  const bundle = await createNeighbourhoodAgent({
    identity:   id,
    joinPairFor: F.joinPairFor,
    transport:  tx,
    offeringMatch: { group: GROUP, localActor: actor, peers: [] },
    members:    memberSeed,
  });
  await bundle.offeringMatch.start();
  await attachSubstrateMirror(bundle, { group: GROUP });
  return bundle;
}

async function callSkill(agent, skillId, args, asWebid = ANNE) {
  const def = agent.skills.get(skillId);
  if (!def) throw new Error(`callSkill: no such skill: ${skillId}`);
  return def.handler({
    parts:    args === undefined ? [] : [DataPart(args)],
    from:     asWebid,
    agent,
    envelope: null,
  });
}

describe('A3 — createGroupV2 storage policy', () => {
  it('defaults to none when storagePolicy is omitted', async () => {
    const bundle = await makeBundle();
    const r = await callSkill(bundle.agent, 'createGroupV2', {
      groupId: 'g-1',
      name:    'Test',
      rules:   {},
    });
    expect(r.storage).toEqual({ policy: 'none' });
    const rulesItem = (await bundle.itemStore.listOpen({ type: 'group-rules' }))
      .find(i => i.source?.groupId === 'g-1');
    expect(rulesItem?.source?.rules?.storage).toEqual({ policy: 'none' });
  });

  it('accepts shared with groupPodUri', async () => {
    const bundle = await makeBundle();
    const r = await callSkill(bundle.agent, 'createGroupV2', {
      groupId:       'g-2',
      name:          'Test',
      rules:         {},
      storagePolicy: 'shared',
      groupPodUri:   'https://circle.pod/',
    });
    expect(r.storage).toEqual({ policy: 'shared', groupPodUri: 'https://circle.pod/' });
  });

  it('rejects shared without groupPodUri', async () => {
    const bundle = await makeBundle();
    const r = await callSkill(bundle.agent, 'createGroupV2', {
      groupId:       'g-3',
      name:          'Test',
      rules:         {},
      storagePolicy: 'shared',
    });
    expect(r?.error).toMatch(/storage-policy-needs-groupPodUri:shared/);
  });

  it('rejects hybrid without groupPodUri', async () => {
    const bundle = await makeBundle();
    const r = await callSkill(bundle.agent, 'createGroupV2', {
      groupId:       'g-4',
      name:          'Test',
      rules:         {},
      storagePolicy: 'hybrid',
    });
    expect(r?.error).toMatch(/storage-policy-needs-groupPodUri:hybrid/);
  });

  it('personal + none ignore groupPodUri', async () => {
    const bundle = await makeBundle();
    const r1 = await callSkill(bundle.agent, 'createGroupV2', {
      groupId:       'g-5',
      name:          'Test',
      rules:         {},
      storagePolicy: 'personal',
      groupPodUri:   'https://ignored.pod/',
    });
    expect(r1.storage).toEqual({ policy: 'personal' });
    const r2 = await callSkill(bundle.agent, 'createGroupV2', {
      groupId:       'g-6',
      name:          'Test',
      rules:         {},
      storagePolicy: 'none',
    });
    expect(r2.storage).toEqual({ policy: 'none' });
  });

  it('rejects unknown policy', async () => {
    const bundle = await makeBundle();
    const r = await callSkill(bundle.agent, 'createGroupV2', {
      groupId:       'g-7',
      name:          'Test',
      rules:         {},
      storagePolicy: 'fancy-new-thing',
    });
    expect(r?.error).toMatch(/storage-policy-unknown:fancy-new-thing/);
  });

  it('pushes the policy into pod-routing on success', async () => {
    const bundle = await makeBundle();
    await callSkill(bundle.agent, 'createGroupV2', {
      groupId:       'g-8',
      name:          'Test',
      rules:         {},
      storagePolicy: 'personal',
    });
    const policy = bundle.podRouting.circlePolicy('g-8');
    expect(policy.policy).toBe('personal');
  });
});

describe('A3 — getCircleStoragePolicy', () => {
  it('returns none default when nothing is configured', async () => {
    const bundle = await makeBundle();
    const r = await callSkill(bundle.agent, 'getCircleStoragePolicy', { groupId: 'never-created' });
    expect(r).toEqual({ policy: 'none', groupPodUri: null });
  });

  it('returns the live pod-routing policy after createGroupV2', async () => {
    const bundle = await makeBundle();
    await callSkill(bundle.agent, 'createGroupV2', {
      groupId:       'g-live',
      name:          'Test',
      rules:         {},
      storagePolicy: 'shared',
      groupPodUri:   'https://circle.pod/',
    });
    const r = await callSkill(bundle.agent, 'getCircleStoragePolicy', { groupId: 'g-live' });
    expect(r).toEqual({ policy: 'shared', groupPodUri: 'https://circle.pod/' });
  });
});

describe('A5 — setCircleStoragePolicy', () => {
  it('upgrades none → shared', async () => {
    const bundle = await makeBundle();
    await callSkill(bundle.agent, 'createGroupV2', {
      groupId: ID['g-upgrade'],
      name:    'Test',
      rules:   {},
    });
    const r = await callSkill(bundle.agent, 'setCircleStoragePolicy', {
      groupId:       ID['g-upgrade'],
      storagePolicy: 'shared',
      groupPodUri:   'https://anne.pod/',
    });
    expect(r.storage).toEqual({ policy: 'shared', groupPodUri: 'https://anne.pod/' });
    expect(bundle.podRouting.circlePolicy(ID['g-upgrade']).policy).toBe('shared');
  });

  it('rejects downgrade to none', async () => {
    const bundle = await makeBundle();
    await callSkill(bundle.agent, 'createGroupV2', {
      groupId:       ID['g-locked'],
      name:          'Test',
      rules:         {},
      storagePolicy: 'shared',
      groupPodUri:   'https://anne.pod/',
    });
    const r = await callSkill(bundle.agent, 'setCircleStoragePolicy', {
      groupId:       ID['g-locked'],
      storagePolicy: 'none',
    });
    expect(r?.error).toBe('storage-policy-downgrade-not-supported');
  });

  it('non-admin cannot change policy', async () => {
    const bundle = await makeBundle(ANNE, [
      { webid: ANNE, role: 'admin' },
      { webid: BOB,  role: 'member' },
    ]);
    await callSkill(bundle.agent, 'createGroupV2', {
      groupId: 'g-perm',
      name:    'Test',
      rules:   {},
    });
    const r = await callSkill(bundle.agent, 'setCircleStoragePolicy', {
      groupId:       'g-perm',
      storagePolicy: 'shared',
      groupPodUri:   'https://anne.pod/',
    }, BOB);
    expect(r?.error).toBe('admin-only');
  });
});
