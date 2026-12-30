/**
 * The key container is the owner's alone to write, also for a circle whose members were all granted BEFORE that deny
 * existed. Its control agent makes no new grant at start, so the deny comes at the owner's first audience round of the
 * session: once per agent, on the device that owns the circle's root only, and a refusal does not stop the round.
 * Built with the app's own control agent (createCircleControlAgent), the one a producer holds.
 */
import { describe, it, expect, vi } from 'vitest';
import { buildGroupKeyResource, generateGroupKey, generateKeypair } from '@onderling/pod-client';
import { createCircleControlAgent } from '../src/v2/circleControlAgent.js';
import { checkKeyAudience } from '../src/v2/keyAudienceCheck.js';

const ROOT = 'https://pod/circle';

class MemPodClient {
  #m = new Map();
  async read(uri) {
    if (!this.#m.has(uri)) { const e = new Error('NOT_FOUND'); e.code = 'NOT_FOUND'; throw e; }
    return { content: this.#m.get(uri) };
  }
  async write(uri, content) { this.#m.set(uri, String(content)); }
}

async function existingCircle({ failOnce = false } = {}) {
  const controllerKey = generateKeypair();
  const member = generateKeypair();
  let fail = failOnce;
  const sharing = {
    grant: vi.fn(async () => {}),
    revoke: vi.fn(async () => {}),
    ownerOnly: vi.fn(async () => { if (fail) { fail = false; throw new Error('pod said no'); } }),
  };
  // the key file as an older version left it: the controller and a member hold the key; no grant this session
  const podClient = new MemPodClient();
  await podClient.write(`${ROOT}/.keys/group.json`, JSON.stringify(buildGroupKeyResource({
    version: 1, groupKey: generateGroupKey(), recipients: [controllerKey.publicKey, member.publicKey],
  })));
  const controlAgent = createCircleControlAgent({
    circleId: 'c1', storagePosture: 'p2', podClient, sharing, controllerKey, circleRootUri: ROOT,
    roster: [{ webId: 'member', publicKey: member.publicKey }],
  });
  const producer = (ownsRoot) => ({ controlAgent, ownsRoot, sealingIdentity: { publicKey: async () => controllerKey.publicKey }, keyHolders: { of: () => null } });
  return { sharing, producer };
}

const round = (prod, log = { info: () => {}, warn: () => {} }) =>
  checkKeyAudience({ circleId: 'c1', producer: prod, storagePosture: 'p2', memberStatusOf: async () => 'in', log });

describe('the key owner\'s round makes the key container owner-only', () => {
  it('an existing circle with a member and no new grant has the deny after the owner\'s first round, once', async () => {
    const { sharing, producer } = await existingCircle();
    const prod = producer(true);
    await round(prod);
    await round(prod);
    expect(sharing.ownerOnly.mock.calls).toEqual([[{ containerUri: `${ROOT}/.keys/` }]]);
    expect(sharing.grant).not.toHaveBeenCalled();
  });

  it('a device that does not own the root sets nothing', async () => {
    const { sharing, producer } = await existingCircle();
    await round(producer(false));
    expect(sharing.ownerOnly).not.toHaveBeenCalled();
  });

  it('a refusal is said, the round still runs, and the next round tries again', async () => {
    const { sharing, producer } = await existingCircle({ failOnce: true });
    const prod = producer(true);
    const warn = vi.fn();
    const r = await round(prod, { info: () => {}, warn });
    expect(r, JSON.stringify(r)).toMatchObject({ checked: true });
    expect(warn).toHaveBeenCalledWith('key', 'keys-owner-only-unset', expect.any(Object));
    await round(prod);
    expect(sharing.ownerOnly).toHaveBeenCalledTimes(2);
  });
});
