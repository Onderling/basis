/**
 * A JOIN OVER NKN ALONE: two devices, no relay, no connection point, one invite that names the admin persona's own NKN
 * address (decision 2026-12-03). Walked to the end: the request, the answer, the admin's roster and the joiner's.
 */
import { describe, it, expect } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { nknAddressOfSeed, PeerGraph, AgentIdentity } from '@onderling/core';
import { decodeInvite, populateAdminAddressesFromInvite } from '../src/core/wizards/joinGroupState.js';
import { EventLog } from '../src/eventLog.js';
import { nknChoiceFrom } from '../src/v2/nknSwitch.js';
import { buildCircleInviteUri, joinCircleFromInvite } from '../src/v2/circleInvite.js';
import { bootRealAgentNode, createCircle, teardown } from './support/pairRealAgents.js';

/** One fake NKN network where a client's address is the one its seed derives, as on real NKN (no identifier). */
function nknNetwork() {
  const made = [];
  const hexBytes = (h) => Uint8Array.from(h.match(/../g).map((x) => parseInt(x, 16)));
  return {
    Client: function (opts) {
      const seed = typeof opts?.seed === 'string' ? opts.seed : null;
      const c = {
        addr: seed ? nknAddressOfSeed(hexBytes(seed)) : `anon${made.length}`, closed: false, sent: [],
        handlers: { connect: [], message: [], error: [] },
        on(ev, cb) { (this.handlers[ev] ??= []).push(cb); },
        async send(to, payload) {
          this.sent.push({ to, payload });
          for (const d of made.filter((x) => x.addr === to && !x.closed)) {
            queueMicrotask(() => { for (const cb of d.handlers.message) cb({ src: c.addr, payload: Buffer.from(payload) }); });
          }
        },
        close() { this.closed = true; },
      };
      queueMicrotask(() => { for (const cb of c.handlers.connect) cb(); });
      made.push(c);
      return c;
    },
    made,
  };
}

// as the relay walks boot a device that holds personas
const deviceStorage = () => ({
  ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend(), allowAddressFallback: false,
  deviceLog: new EventLog({ initial: [], muted: [] }),
});

const until = async (fn, ms = 5000) => {
  const end = Date.now() + ms;
  for (;;) { const v = await fn(); if (v || Date.now() > end) return v; await new Promise((r) => setTimeout(r, 25)); }
};

async function boot(net, label, { withPersona = false } = {}) {
  const on = {};
  const graph = new PeerGraph();   // the shells' address book, as each of them hands it
  const nknChoices = { read: async () => ({ ...on }), setInvite: async () => {} };
  on.default = { persona: nknChoiceFrom('always') };
  const n = await bootRealAgentNode(label, { contactChannel: true, redeemTimeoutMs: 6_000, agentOpts: { ...deviceStorage(), nknChoices, peerGraph: () => graph } });
  n.graph = graph;
  if (withPersona) { n.personaId = (await n.agent.callSkill('agents', 'createProfile', { name: 'Werk' })).id; on[n.personaId] = { persona: nknChoiceFrom('always') }; }
  await n.agent.connectPeerTransport({ nknLib: net, onPeerMessage: (env) => n._routerRef.fn?.(env) });
  return n;
}
const webids = async (n, groupId) => ((await n.agent.callSkill('pinboard', 'listGroupMembers', { groupId }))?.members ?? []).map((m) => m.webid);
const POD = 'https://pod.test/ann/';

/** Ann's circle and its invite, and Bo's try to join it as the second persona. */
async function walk({ pod }, check) {
  const net = nknNetwork(); const ann = await boot(net, 'ann'); const bo = await boot(net, 'bo', { withPersona: true });
  const got = [];   // what reaches Ann's app, as the secure agent hands it on
  const route = ann._routerRef.fn;
  ann._routerRef.fn = (env) => { got.push(env); return route(env); };
  try {
    const { groupId } = await createCircle(ann, { name: 'Buurt', handle: 'ann', ...(pod ? { storage: 'shared', groupPodUri: POD } : {}) });
    expect(await until(() => net.made.length > 2), "the persona's own NKN client").toBe(true);
    const invite = await buildCircleInviteUri({
      callSkill: (a, o, x) => ann.agent.callSkill(a, o, x), circleId: groupId, inviteNkn: ann.agent.inviteNkn,
      adminPeerAddr: ann.agent.circleSelf?.(groupId)?.webid ?? ann.pubKey, ...(pod ? { podBacked: true, podUrl: POD } : {}),
    });
    const read = {}; decodeInvite(invite.uri, read);   // what both shells do with an invite before the wizard opens
    expect(typeof read.invite?.adminNknAddr, "the invite names the admin's NKN address").toBe('string');
    await populateAdminAddressesFromInvite({ peerGraph: bo.graph, invite: read.invite });
    const joined = await joinCircleFromInvite({
      inviteUri: invite.uri, callSkill: (a, o, x) => bo.agent.callSkill(a, o, x), sendPeerRedeem: bo.sendPeerRedeem, handle: 'bo',
      rulesAccepted: true, persona: bo.personaId, circleAddressFor: (c) => bo.agent.circleAddressFor?.(c) ?? null,
      signCircleLink: (a, b, x) => bo.agent.signCircleLink?.(a, b, x) ?? null, onJoined: bo.onJoined,
    });
    await check({ net, ann, bo, groupId, invite: read.invite, joined, got });
  } finally { await teardown(ann, bo); }
}

describe('a second persona joins over NKN alone', () => {
  it('a circle with a pod: both rosters hold them by their own key, and a request signed by another key is refused', () => walk({ pod: true }, async ({ net, ann, bo, groupId, joined, got }) => {
    expect(joined?.error ?? null).toBeNull();
    const me = bo.agent.persona(bo.personaId).chatId.pubKey;
    const both = [ann.agent.circleSelf(groupId).webid, me].sort();
    expect(await until(async () => (await webids(ann, groupId)).length > 1, 10_000)).toBe(true);
    expect((await webids(ann, groupId)).sort(), "Ann's roster").toEqual(both);
    expect(await until(async () => (await webids(bo, groupId)).length > 1, 10_000)).toBe(true);
    expect((await webids(bo, groupId)).sort(), "Bo's roster").toEqual(both);

    const request = got.find((e) => e.payload?.subtype === 'group-redeem-request');
    expect({ via: request.via, signer: request.signer }).toEqual({ via: 'nkn', signer: me });
    expect(net.made.some((c) => c.addr === request.from), 'the sender address is an NKN address').toBe(true);
    // no NKN address became a person's name
    const members = JSON.stringify((await ann.agent.callSkill('pinboard', 'listGroupMembers', { groupId })).members);
    for (const c of net.made) expect(members.includes(c.addr), 'an NKN address on the roster').toBe(false);
    // nothing readable on the network names Bo's main key
    const wire = net.made.flatMap((c) => c.sent.map((x) => Buffer.from(x.payload).toString()));
    expect(wire.filter((x) => x.includes(bo.pubKey)).length).toBe(0);

    // the same request, signed by someone else: the pair in it is not theirs
    const other = (await AgentIdentity.generate(new VaultMemory())).pubKey;
    const { code, joinPair, rulesAccepted } = request.payload;
    const verdict = await ann.agent.callSkill('pinboard', 'verifyMembershipCodeForPeer', { groupId, code, joinPair, rulesAccepted, requesterWebid: other });
    expect(verdict?.error).toBe('join-pair-missing');
    await ann._routerRef.fn({ ...request, signer: other, payload: { ...request.payload, requestId: 'gr-other' } });
    expect((await webids(ann, groupId)).sort()).toEqual(both);
  }), 120_000);

  it('a circle with no pod and no relay: nothing is asked over NKN, and the join fails', () => walk({ pod: false }, async ({ net, ann, groupId, invite, joined, got }) => {
    expect(joined?.error ?? null).not.toBeNull();
    expect(net.made.flatMap((c) => c.sent).some((x) => x.to === invite.adminNknAddr), 'something went to the admin').toBe(false);
    expect(got.some((e) => e.payload?.subtype === 'group-redeem-request')).toBe(false);
    expect(await webids(ann, groupId)).toHaveLength(1);
  }), 120_000);
});
