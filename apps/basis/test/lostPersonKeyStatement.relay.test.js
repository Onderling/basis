/**
 * Anna takes a lost phone out: her address moves, and the old one is withdrawn "up to" her new person key's statement.
 * Bea never gets that statement, nor the new address. She then holds neither an address nor a person key of Anna's, so the announcement that
 * carries it is the only way back. That door must stay shut for a statement somebody else made:
 *   - another member's own making, with a reveal of their own, or with the reveal copied from Anna's real statement;
 *   - the lost phone's, signed with the withdrawn address, which it still holds.
 * Neither is taken, and Anna's own still is.
 */
import { it, expect, afterEach } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import {
  signSpine, signCeremonyReveal, personKeyFacts, personKeyPubKeyB64, signMemberProof, deriveCircleAddress, signCircleLinkFromSeed, PERSON_KEY_KIND,
} from '@onderling/core';
import { EventLog } from '../src/eventLog.js';
import { rosterBindingVerifier } from '../src/v2/membershipRail.js';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, createCircle, joinExistingCircle, bindCircleAddresses, sendCircleChat, until, teardown } from './support/pairRealAgents.js';

let nodes = []; let relay = null;
afterEach(async () => { await teardown(...nodes).catch(() => {}); nodes = []; await relay?.close?.(); relay = null; });

const boot = async (label) => {
  const ref = {};
  ref.node = await bootRealAgentNode(label, {
    agentOpts: { allowAddressFallback: false, ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: new EventLog({ initial: [], muted: [] }) },
    verifyChatBinding: rosterBindingVerifier((...a) => ref.node.agent.callSkill(...a)),
  });
  nodes.push(ref.node); return ref.node;
};
const soon = (check, what, timeout = 30_000) => until(async () => ((await check()) ? true : null), { timeout, step: 200 }).then((r) => expect(r, what).toBe(true));

it('a person-key statement somebody else made does not come in by the announcement, and the person\'s own still does', async () => {
  relay = await startJourneyRelay();
  const anna = await boot('anna'); const bea = await boot('bea'); const cas = await boot('cas');
  await connectNodesOverRelay(nodes, { relayUrl: relay.url });
  const { groupId: G } = await createCircle(anna, { name: 'Thuis' });
  for (const [handle, n] of [['bea', bea], ['cas', cas]]) await joinExistingCircle(anna, n, { groupId: G, handle });
  await bindCircleAddresses(nodes, G);
  const rowAtBea = async () => (await bea.agent.callSkill('pinboard', 'listGroupMembers', { groupId: G })).members.find((m) => m.webid === anna.pubKey);
  await soon(async () => (await rowAtBea())?.personKey?.version === 1, 'Bea never knew Anna\'s person key');
  const keysAt = (n) => n.agent.membershipRail.storedStatements(G).map((x) => x.body).filter((b) => b.kind === PERSON_KEY_KIND);
  const lostPhone = await anna.agent.circleIdentityFor(G);   // what the lost phone keeps: the key of the address of now

  // Bea misses the statement and the new address, however they come: the fan, a catch-up, the announcement (kept aside)
  let missing = true; const aside = []; const live = bea._routerRef.fn;
  bea._routerRef.fn = (env) => {
    const p = env?.payload ?? {};
    if (missing && p.subtype === 'circle-address-announce') { aside.push(env); return undefined; }
    if (missing && (p.subtype === 'circle-membership-catchup-batch' || [PERSON_KEY_KIND, 'address'].includes(p.event?.body?.kind))) return undefined;
    return live(env);
  };
  const { mnemonic } = await anna.agent.callSkill('household', 'revealOwnerPhrase', {});
  const done = await anna.agent.callSkill('household', 'revokeDevice', { mnemonic, deviceId: 'lost-1', circleIds: [G] });
  expect(done?.rekey?.ok, JSON.stringify(done)).toBe(true);
  await soon(async () => { const r = await rowAtBea(); return r && !r.personKey && !r.circleAddress; }, 'Bea still shows a key or an address of Anna\'s: this proves nothing');
  await soon(() => keysAt(cas).length > 0, 'Cas never got the real statement');
  await soon(() => aside.some((e) => e.payload.announcements?.some((a) => a.personKeyStatement)), 'no announcement carried the statement');
  const real = keysAt(cas)[0];

  const seed = new Uint8Array(32).fill(66); const address = deriveCircleAddress(seed, G);
  const forged = { version: real.payload.version, seed: new Uint8Array(32).fill(67) };
  const pubKey = personKeyPubKeyB64(forged.seed); const own = { circleId: G, kind: PERSON_KEY_KIND, subject: anna.pubKey, authorRef: anna.pubKey };
  const ownReveal = signCeremonyReveal(new Uint8Array(32).fill(68), { ...own, facts: personKeyFacts({ version: forged.version, pubKey }) });
  const attempt = async (identity, reveal, parent, from) => {
    const statement = signSpine(identity, { kind: PERSON_KEY_KIND, circleId: G, subject: anna.pubKey, payload: { version: forged.version, pubKey, reveal, by: anna.pubKey, authorRef: anna.pubKey }, parent });
    await live({ from, to: bea.agent.circleAddressFor(G), ts: Date.now(), payload: { subtype: 'circle-address-announce', circleId: G, msgId: `forged-${statement.body.hash}`, ts: Date.now(), announcements: [{
      memberWebid: anna.pubKey, circleId: G, circleAddress: address, circleAddressProof: signCircleLinkFromSeed(seed, G, G, address, anna.pubKey),
      memberProof: signMemberProof(forged, G, address, anna.pubKey), personKeyStatement: statement,
    }] } });
  };
  const casSigns = await cas.agent.circleIdentityFor(G); const casAt = cas.agent.circleAddressFor(G);
  const ingest = bea.agent.membershipRail.ingest; const answers = [];
  bea.agent.membershipRail.ingest = async (...a) => { const r = await ingest.apply(bea.agent.membershipRail, a); if (a[1]?.body?.kind === PERSON_KEY_KIND) answers.push(r?.ok === true); return r; };
  for (const [who, ...how] of [
    ['another member, a reveal of their own', casSigns, ownReveal, null, casAt],
    ['another member, Anna\'s reveal copied', casSigns, real.payload.reveal, null, casAt],
    ['the lost phone, after the cut', lostPhone, ownReveal, real.hash, casAt],
    ['the lost phone, Anna\'s reveal copied', lostPhone, real.payload.reveal, real.hash, casAt],
  ]) {
    const asked = answers.length;
    await attempt(...how);
    expect(answers.slice(asked), `${who}: the lane was asked, and refused`).toEqual([false]);
    expect(keysAt(bea), who).toEqual([]);
    const row = await rowAtBea();
    expect([row.personKey, row.circleAddress, row.circleAddresses], who).toEqual([undefined, undefined, undefined]);
  }

  missing = false;
  for (const env of aside) await live(env);
  await soon(async () => (await rowAtBea())?.circleAddress === anna.agent.circleAddressFor(G), 'Anna\'s own was not taken any more');
  expect(keysAt(bea).map((b) => b.hash)).toContain(real.hash);
  await sendCircleChat(anna, { groupId: G, msgId: 'after', text: 'daar ben ik weer' });
  await soon(() => (bea.chatRail.storedStatements(G) ?? []).some((x) => x.body?.payload?.text === 'daar ben ik weer'), 'Bea does not hear Anna');
}, 180_000);
