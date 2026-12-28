/**
 * Nobody joins a circle that cannot reach them. A join asked over NKN is reached afterwards only through the circle's
 * shared pod (NKN carries no circle address), so there is one condition for every persona (`redeemMayAskOverNkn`): the
 * joiner asks over NKN only for a circle that keeps one, and the admin checks it again before it spends the code. A
 * circle may mix members on a connection point and members on NKN; a request over a connection point is not touched.
 */
import { describe, it, expect, vi } from 'vitest';
import { makeSendGroupRedeemRequest, makeHandleGroupRedeemRequest, redeemMayAskOverNkn } from '../src/core/handlers/groupRedeem.js';
import { circleKeepsSharedPod } from '../src/v2/circleStoragePolicy.js';
import { inviteRefusalOf, inviteRefusalKey } from '../src/v2/inviteRefusals.js';
import en from '../src/locales/circle.en.json' with { type: 'json' };
import nl from '../src/locales/circle.nl.json' with { type: 'json' };

const quiet = { warn() {}, error() {}, info() {} };
const SIGNER = 'joiner-person-key';

/** The admin's skills: the circle's storage as `getCircleStoragePolicy` says it, and a code that always holds. */
function adminSkills(policy) {
  return vi.fn(async (_app, opId) => {
    if (opId === 'getCircleStoragePolicy') return policy === null ? { error: 'not-found' } : { policy, groupPodUri: policy === 'none' ? null : 'https://pod.test/c/' };
    if (opId === 'verifyMembershipCodeForPeer') return { ok: true, codeId: 'c1', validUntil: 9 };
    return null;
  });
}
async function ask({ policy, via }) {
  const callSkill = adminSkills(policy);
  const answers = [];
  const handle = makeHandleGroupRedeemRequest({ callSkill, sendPeer: async (_to, p) => { answers.push(p); }, logger: quiet });
  await handle('nkn.joiner.test', { requestId: 'r1', groupId: 'circle-42', code: 'ABC' }, { signer: SIGNER, via });
  return { verified: callSkill.mock.calls.some(([, op]) => op === 'verifyMembershipCodeForPeer'), answer: answers[0] };
}

describe('the admin admits over NKN only into a circle that can reach the joiner', () => {
  it('over NKN into a circle with no shared pod: refused by name, and the code is not spent', async () => {
    const { verified, answer } = await ask({ policy: 'none', via: 'nkn' });
    expect(verified, 'the code was checked (and spent)').toBe(false);
    expect(answer?.error).toBe('circle-cannot-reach-you');
    expect(answer?.ok).toBeUndefined();
  });
  it('over NKN into a circle with a shared pod: admitted as before', async () => {
    for (const policy of ['shared', 'hybrid']) {
      const { verified, answer } = await ask({ policy, via: 'nkn' });
      expect(verified, policy).toBe(true);
      expect(answer?.ok, policy).toBe(true);
    }
  });
  it('a device that does not hold the circle (a sibling on the same NKN address) stays silent', async () => {
    const { verified, answer } = await ask({ policy: null, via: 'nkn' });
    expect(verified).toBe(false);
    expect(answer, 'it answered, and could overtake the real admin').toBeUndefined();
  });
  it('over a connection point, a circle with no pod is not touched', async () => {
    const { verified, answer } = await ask({ policy: 'none', via: null });
    expect(verified).toBe(true);
    expect(answer?.ok).toBe(true);
  });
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
