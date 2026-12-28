// @reads-source: the two locale files are read as text for the refusal's words, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * A PAIR STAYS A PAIR (Frits 2026-12-27: "keep a pair a pair"). The admitting device of a pair circle that already holds
 * two people refuses a third, before any code is checked or any redemption is written; a member who is already one of
 * the two (a second request, a re-join) still goes through. Circles that are not pair circles are not touched.
 */
import { describe, it, expect } from 'vitest';
import { makeHandleGroupRedeemRequest } from '../src/core/handlers/groupRedeem.js';
import { INVITE_REFUSALS, inviteRefusalKey } from '../src/v2/inviteRefusals.js';

const QUIET = { warn() {}, info() {}, debug() {} };
const PAIR = 'pair-0123456789abcdef01234567';

function handler(members, { noCode = false } = {}) {
  const sent = [];
  const verified = [];
  const h = makeHandleGroupRedeemRequest({
    callSkill: async (app, op, args) => {
      if (op === 'listGroupMembers') return { members: (members[args.groupId] ?? []).map((m) => (typeof m === 'string' ? { webid: m } : m)) };
      // as the real code check: "no code here" first, then the handler's refusal, then the admit
      if (op === 'verifyMembershipCodeForPeer') { if (noCode) return { error: 'no-code-here' }; if (args.refuseWith) return { error: args.refuseWith }; verified.push(args); return { codeId: 'c1', validUntil: 9e12 }; }
      return { ok: true };
    },
    sendPeer: async (to, payload) => { sent.push({ to, payload }); },
    logger: QUIET,
  });
  return { h, sent, verified };
}

describe('the admitting side of a pair circle', () => {
  it('refuses a third person: nothing is admitted, the reply is the pair-full refusal', async () => {
    const { h, sent, verified } = handler({ [PAIR]: ['pk-anna', 'pk-bea'] });
    await h('pk-cato', { requestId: 'r1', groupId: PAIR, code: 'ABC' });
    expect(verified).toEqual([]);
    expect(sent.map((s) => s.payload.error)).toEqual(['pair-full']);
  });
  it('a sibling device that holds no code for the pair stays silent, full or not (its roster may lag)', async () => {
    const { h, sent } = handler({ [PAIR]: ['pk-anna', 'pk-bea'] }, { noCode: true });
    await h('pk-cato', { requestId: 'r1', groupId: PAIR, code: 'ABC' });
    expect(sent).toEqual([]);
  });
  it('lets the second person in, and one of the two again: by the address that sent it, or over NKN by the key that signed', async () => {
    const one = handler({ [PAIR]: ['pk-anna'] });
    await one.h('pk-bea', { requestId: 'r1', groupId: PAIR, code: 'ABC' });
    expect(one.verified).toHaveLength(1);
    const again = handler({ [PAIR]: ['pk-anna', { webid: 'pk-bea', circleAddresses: ['ca-bea'] }] });
    await again.h('pk-bea', { requestId: 'r2', groupId: PAIR, code: 'ABC' });
    await again.h('ca-bea', { requestId: 'r3', groupId: PAIR, code: 'ABC' });
    // over NKN from a new address: the signing key is who asks
    await again.h('nkn-new-addr', { requestId: 'r4', groupId: PAIR, code: 'ABC' }, { via: 'nkn', signer: 'pk-bea' });
    expect(again.verified).toHaveLength(3);
  });
  it('a circle address named in the request BODY does not count: a third person cannot pass as one of the two by naming it', async () => {
    const { h, sent, verified } = handler({ [PAIR]: ['pk-anna', { webid: 'pk-bea', circleAddresses: ['ca-bea'] }] });
    await h('pk-cato', { requestId: 'r1', groupId: PAIR, code: 'ABC', circleAddress: 'ca-bea' });
    expect(verified).toEqual([]);
    expect(sent.map((s) => s.payload.error)).toEqual(['pair-full']);
  });
  it('a circle that is not a pair circle is not counted', async () => {
    const { h, verified } = handler({ k1: ['pk-anna', 'pk-bea'] });
    await h('pk-cato', { requestId: 'r1', groupId: 'k1', code: 'ABC' });
    expect(verified).toHaveLength(1);
  });
  it('the refusal is in the closed set and has words in both languages', async () => {
    expect(INVITE_REFUSALS).toContain('pair-full');
    const { readFileSync } = await import('node:fs');
    const key = inviteRefusalKey('pair-full');
    for (const lang of ['en', 'nl']) {
      const b = JSON.parse(readFileSync(new URL(`../src/locales/circle.${lang}.json`, import.meta.url), 'utf8'));
      const text = key.split('.').slice(1).reduce((o, k) => o?.[k], b.circle ?? b)?.text;
      expect(typeof text === 'string' && text.length > 0, `${lang} ${key}`).toBe(true);
    }
  });
});
