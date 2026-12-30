/**
 * Nobody joins a circle that cannot reach them. A join asked over NKN is reached afterwards only through the circle's
 * shared pod (NKN carries no circle address), so there is one condition for every persona (`redeemMayAskOverNkn`): the
 * joiner asks over NKN only for a circle that keeps one, and the admin checks it again before it spends the code. A
 * circle may mix members on a connection point and members on NKN; a request over a connection point is not touched.
 * The admin side drives the real pinboard, so a device that does not hold the circle is the real one.
 */
import { describe, it, expect } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { AgentIdentity } from '@onderling/core';
import { bootRealAgentNode, createCircle, teardown } from './support/pairRealAgents.js';
import { makeSendGroupRedeemRequest, makeHandleGroupRedeemRequest, redeemMayAskOverNkn } from '../src/core/handlers/groupRedeem.js';
import { circleKeepsSharedPod } from '../src/v2/circleStoragePolicy.js';
import { inviteRefusalOf, inviteRefusalKey } from '../src/v2/inviteRefusals.js';
import en from '../src/locales/circle.en.json' with { type: 'json' };
import nl from '../src/locales/circle.nl.json' with { type: 'json' };

const quiet = { warn() {}, error() {}, info() {} };
const POD = 'https://pod.test/buurt/';

/**
 * The real admin: a booted node with its real pinboard (no skill mocked), and the redeem handler over it, as
 * inboundWiring builds it. `ask` sends one request as the transport would hand it on, and returns the answer, if any.
 */
function adminOver(node) {
  const answers = [];
  const handle = makeHandleGroupRedeemRequest({
    callSkill: (a, o, x) => node.agent.callSkill(a, o, x), sendPeer: async (_to, p) => { answers.push(p); return { delivered: true }; }, logger: quiet,
  });
  return async ({ groupId, code, via }) => {
    answers.length = 0;
    const signer = (await AgentIdentity.generate(new VaultMemory())).pubKey;
    await handle(via === 'nkn' ? 'nkn.joiner.test' : signer, { requestId: `r-${Math.random()}`, groupId, code }, { signer, via });
    return answers[0];
  };
}
const codeOf = async (node, groupId) => (await node.agent.callSkill('pinboard', 'getCurrentMembershipCode', { groupId }))?.code;
const rosterOf = async (node, groupId) => ((await node.agent.callSkill('pinboard', 'listGroupMembers', { groupId }))?.members ?? []).length;

describe('the admin admits over NKN only into a circle that can reach the joiner (the real pinboard)', () => {
  it('a circle with no shared pod: refused by name before anything is written; over a connection point it is not touched', async () => {
    const ann = await bootRealAgentNode('ann');
    try {
      const { groupId } = await createCircle(ann, { name: 'Buurt', handle: 'ann' });
      const code = await codeOf(ann, groupId);
      expect(typeof code).toBe('string');
      const ask = adminOver(ann);
      expect((await ask({ groupId, code, via: 'nkn' }))?.error).toBe('circle-cannot-reach-you');
      expect(await rosterOf(ann, groupId), 'nobody was written in').toBe(1);
      // the same request over a connection point passes this check (it fails later, for want of a join pair)
      expect((await ask({ groupId, code, via: null }))?.error).not.toBe('circle-cannot-reach-you');
    } finally { await teardown(ann); }
  }, 60_000);

  it('a circle with a shared pod passes the check', async () => {
    const ann = await bootRealAgentNode('ann');
    try {
      const { groupId } = await createCircle(ann, { name: 'Buurt', handle: 'ann', storage: 'shared', groupPodUri: POD });
      const answer = await adminOver(ann)({ groupId, code: await codeOf(ann, groupId), via: 'nkn' });
      expect(answer?.error, JSON.stringify(answer)).not.toBe('circle-cannot-reach-you');
    } finally { await teardown(ann); }
  }, 60_000);

  it('a device that does not hold the circle (a sibling on the same NKN address) stays silent', async () => {
    const ann = await bootRealAgentNode('ann');
    const sib = await bootRealAgentNode('sib');
    try {
      const { groupId } = await createCircle(ann, { name: 'Buurt', handle: 'ann' });
      const answer = await adminOver(sib)({ groupId, code: await codeOf(ann, groupId), via: 'nkn' });
      expect(answer, 'it answered, and could overtake the real admin').toBeUndefined();
    } finally { await teardown(ann, sib); }
  }, 60_000);

  it('the refusal is in the closed set, and said in en and nl', () => {
    expect(inviteRefusalOf('circle-cannot-reach-you')).toBe('circle-cannot-reach-you');
    expect(inviteRefusalKey('circle-cannot-reach-you')).toBe('circle.invite.cannot_reach_you');
    expect(en.invite.cannot_reach_you.text).toBeTruthy();
    expect(nl.invite.cannot_reach_you.text).toBeTruthy();
  });
});

/** The joiner's first try: the options its request leaves with. */
async function firstSend({ persona, podBacked }) {
  const sent = [];
  const send = makeSendGroupRedeemRequest({
    sendPeer: async (addr, payload, opts) => { sent.push(opts); return { delivered: true }; },
    pendingMap: new Map(), isPeerConnected: () => true, timeoutMs: 50, retryMs: 10, logger: quiet,
    circleAddressFor: () => null, signCircleAddress: () => null,
    circleSelfFor: () => (persona ? { webid: 'persona-key', sendAs: 'persona-key', personKey: 'persona-key' } : null),
  });
  send({ adminPeerAddr: 'admin-key', groupId: 'circle-42', code: 'ABC', podBacked, nknAddr: 'nkn.admin.test' }).catch(() => {});
  for (let i = 0; i < 20 && !sent.length; i++) await new Promise((r) => setTimeout(r, 5));
  return sent[0];
}

describe('the joiner asks over NKN only when the circle would reach them', () => {
  it('a persona, a circle with no shared pod: the route must carry the circle address, so no NKN', async () => {
    const opts = await firstSend({ persona: true, podBacked: false });
    expect(opts?.scope?.requireAliasCapable).toBe(true);
    expect(opts?.nknAddr).toBeUndefined();
  });
  it('a persona, a circle with a shared pod: asked at the invite\'s NKN address', async () => {
    const opts = await firstSend({ persona: true, podBacked: true });
    expect(opts?.scope?.requireAliasCapable).toBe(false);
    expect(opts?.nknAddr).toBe('nkn.admin.test');
  });
  it('the general self still asks only over a route that carries the circle address', async () => {
    const opts = await firstSend({ persona: false, podBacked: true });
    expect(opts?.scope?.requireAliasCapable).toBe(true);
    expect(opts?.nknAddr).toBeUndefined();
  });
  it('one condition, read from one storage answer', () => {
    expect(redeemMayAskOverNkn({ podBacked: circleKeepsSharedPod({ pod: 'shared' }) })).toBe(true);
    expect(redeemMayAskOverNkn({ podBacked: circleKeepsSharedPod({ pod: 'hybrid' }) })).toBe(true);
    expect(redeemMayAskOverNkn({ podBacked: circleKeepsSharedPod({ pod: 'personal' }) })).toBe(false);
    expect(redeemMayAskOverNkn({ podBacked: circleKeepsSharedPod(null) })).toBe(false);
  });
});
