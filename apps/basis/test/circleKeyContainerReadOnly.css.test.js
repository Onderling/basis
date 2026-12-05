/**
 * ONLY THE POD'S OWNER WRITES A CIRCLE'S KEY FILE, ON A REAL POD. A member is granted read and write on the circle's
 * container, and read only on its key container (`.keys/`), so another app version on a member's device cannot wrap the
 * group key to a key of its choosing or rotate a holder out. The model says the narrower grant narrows what the
 * container's grant passes down; this shows what a Community Solid Server actually does with the grants the producer
 * writes, with two separate accounts:
 *   - the member reads the key file and writes the circle's content;
 *   - the member's write to the key file is refused (by the pod: nothing in the app has to);
 *   - the owner still writes it (a second member joins, the first is removed: both rewrite the file).
 *
 * Gated like circlePodGrantToPodWebId: CSS_URL + CSS_A_* (owner) + CSS_B_* (member).
 * `node scripts/run-integration.mjs --provision --only=circleKeyContainerReadOnly` boots a server and mints both.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { produceWithPair } from './support/deviceSealingKeyPair.js';

const CSS_URL = process.env.CSS_URL;
const HAVE_A = !!(process.env.CSS_A_CLIENT_ID && process.env.CSS_A_CLIENT_SECRET && process.env.CSS_A_WEBID);
const HAVE_B = !!(process.env.CSS_B_CLIENT_ID && process.env.CSS_B_CLIENT_SECRET && process.env.CSS_B_WEBID);
const SUITE = CSS_URL && HAVE_A && HAVE_B ? describe : describe.skip;

let PodClient, SolidOidcAuth, generateKeypair, SolidVault, VaultMemory;
let createCircleControlAgentRouter, createCirclePodSharing;

beforeAll(async () => {
  if (!(CSS_URL && HAVE_A && HAVE_B)) return;
  ({ PodClient, SolidOidcAuth, generateKeypair } = await import('@onderling/pod-client'));
  ({ VaultMemory } = await import('@onderling/vault'));
  ({ SolidVault } = await import('@onderling/oidc-session'));
  ({ createCircleControlAgentRouter } = await import('../src/v2/circlePodProducer.js'));
  ({ createCirclePodSharing } = await import('../src/v2/circlePodSharing.js'));
});

class MemVault {
  #m = new Map();
  async get(k) { return this.#m.get(k); }
  async set(k, v) { this.#m.set(k, String(v)); }
  async delete(k) { this.#m.delete(k); }
  async has(k) { return this.#m.has(k); }
}

async function authFor({ clientId, clientSecret, webid }) {
  const vault = new VaultMemory();
  const sv = new SolidVault({ webid, vault });
  await sv.login({ clientId, clientSecret, oidcIssuer: process.env.CSS_OIDC_ISSUER || CSS_URL });
  const auth = new SolidOidcAuth({ vault: sv });
  return { client: new PodClient({ podRoot: CSS_URL, auth }), fetch: auth.getAuthenticatedFetch(), webid };
}

/** The pod's own answer to a write, by status: a probe that says which branch it took. */
const writeStatus = async (fetchFn, uri, body) => {
  const res = await fetchFn(uri, { method: 'PUT', headers: { 'content-type': 'application/json' }, body });
  return res.status;
};
const readStatus = async (fetchFn, uri) => (await fetchFn(uri, { method: 'GET' })).status;

SUITE('only the owner writes a circle\'s key file (CSS)', () => {
  const aliceBase = (process.env.CSS_A_ROOT || `${CSS_URL}alice/circles`).replace(/\/$/, '');

  it('a member reads the key file and writes content; their key-file write is refused; the owner still writes it', async () => {
    const alice = await authFor({ clientId: process.env.CSS_A_CLIENT_ID, clientSecret: process.env.CSS_A_CLIENT_SECRET, webid: process.env.CSS_A_WEBID });
    const ben = await authFor({ clientId: process.env.CSS_B_CLIENT_ID, clientSecret: process.env.CSS_B_CLIENT_SECRET, webid: process.env.CSS_B_WEBID });

    const circleId = `kr-${generateKeypair().publicKey.replace(/[^a-zA-Z0-9]/g, '').slice(-12)}`;
    const circleRootUri = `${aliceBase}/${circleId}`;
    const keyUri = `${circleRootUri}/.keys/group.json`;
    const prod = await produceWithPair({
      circleId, storagePosture: 'p2', vault: new MemVault(), generateKeypair,
      makePodClient: () => alice.client, circleRootUri,
      sharing: createCirclePodSharing({ fetch: alice.fetch, ownerWebId: alice.webid }),
    });
    const self = await prod.sealingIdentity.ensure();
    const sealed0 = (await prod.controlAgent.sealingStrategy(self.privateKey)).seal('alleen voor de kring');
    await alice.client.write(`${circleRootUri}/items/note.json`, JSON.stringify({ sealed: sealed0 }), { contentType: 'application/json' });

    const router = createCircleControlAgentRouter((id) => (id === circleId ? prod : null));
    const benKey = generateKeypair();
    const ref = `circle-address-of-ben-${circleId}`;
    await router.addMember({ webId: ref, publicKey: benKey.publicKey, role: 'member', groupId: circleId, podAgent: ben.webid });

    const keyFileBefore = await alice.client.read(keyUri, { decode: 'string' });
    expect(await readStatus(ben.fetch, keyUri), 'the member cannot read the key file').toBe(200);
    expect(await writeStatus(ben.fetch, `${circleRootUri}/items/ben.json`, JSON.stringify({ sealed: 'x' })), 'the member cannot write content').toBeLessThan(300);
    expect(await writeStatus(ben.fetch, keyUri, JSON.stringify({ forged: true })), 'the member wrote the key file').toBe(403);
    expect(await alice.client.read(keyUri, { decode: 'string' }), 'the key file changed under the refused write').toEqual(keyFileBefore);

    // the owner still writes it: a second member joins (the file is rewritten to them too), then Ben leaves (rotated)
    const cas = generateKeypair();
    await router.addMember({ webId: `circle-address-of-cas-${circleId}`, publicKey: cas.publicKey, role: 'member', groupId: circleId });
    const afterJoin = await alice.client.read(keyUri, { decode: 'string' });
    expect(afterJoin).not.toEqual(keyFileBefore);
    await router.removeMember({ webId: ref, groupId: circleId });
    expect(await alice.client.read(keyUri, { decode: 'string' })).not.toEqual(afterJoin);
    expect(await readStatus(ben.fetch, keyUri), 'a removed member still reads the key file').toBeGreaterThanOrEqual(400);
  }, 120_000);
});
