/**
 * WHAT THE OLD ADDRESS SIGNED UP TO ITS END, SAID ONCE MORE AHEAD OF A KEPT RETIREMENT (docs/decisions.md 2027-01-02). A
 * re-key cut off before its fan ended leaves the introduction (the retirement's named end, `upTo`) unsaid, perhaps more
 * than that; at the next start only the retirement went out again, and a member that folded it held a cut it could not
 * walk. So the kept retirement brings the old address's own chain back from its end, oldest first, before itself.
 */
import { describe, it, expect } from 'vitest';
import { createAddressRetirement } from '../src/core/agent/addressRetirement.js';
import { createSpeakAsHeard } from '../src/v2/speakAsHeard.js';

const C = 'circle-1'; const OLD = 'old-address'; const NOW = 'now-address';
const st = (hash, parentHash, author = OLD, kind = 'address') => ({ body: { hash, parentHash, author, kind, subject: 'me' } });

function setup(stored) {
  const sent = [];
  const retirement = createAddressRetirement({
    membershipEmit: () => async (act) => { sent.push(`retirement:${act.subject}`); return { body: { kind: act.kind, subject: act.subject, hash: 'r1' } }; },
    profileIdOf: () => 'default', circleSelfRef: () => 'me', circleAddressFor: () => NOW, speakAsHeard: createSpeakAsHeard(), rereadCircleRoster: () => {},
    signsHere: () => false, spineOpen: () => true, queueOwnSpineAct: async () => {}, forwardKeyAct: async () => {}, banHere: async () => {},
    keyRail: () => null, sealHold: { heldAbove: () => null }, loadSpineOutbox: async () => {}, spineOutbox: new Map(),
    storedStatements: () => stored, signOnLane: async () => null,
    callSkill: async (_app, op, args) => {
      if (op === 'broadcastCircleMembership') { sent.push(args.event.body.hash); return { sent: 1, attempted: 1, errors: [], outcomes: [{ outcome: 'written' }] }; }
      return {};
    },
  });
  return { retirement, sent };
}

describe('a kept retirement brings the old address\'s chain up to its end', () => {
  // the old address's chain: join ← person key ← the introduction (the end); before it, another author's statement
  const stored = [st('other', null, 'someone-else'), st('h-join', 'other'), st('h-pk', 'h-join'), st('h-intro', 'h-pk')];

  it('said as kept at a later start: the end first, then its parents going back as far as the author stays the old address, then the retirement', async () => {
    const { retirement, sent } = setup(stored);
    expect(await retirement.sayRetirement({ circleId: C, address: OLD, reveal: {}, upTo: 'h-intro' }, { asKept: true, withEnd: true })).toBe(true);
    expect(sent).toEqual(['h-intro', 'h-pk', 'h-join', `retirement:${OLD}`]);
  });

  it('a retirement said in its own ceremony says nothing more, the re-key\'s early one (kept, said as it is) included; one that names no end neither', async () => {
    const a = setup(stored);
    await a.retirement.sayRetirement({ circleId: C, address: OLD, reveal: {}, upTo: 'h-intro' });
    const e = setup(stored);
    await e.retirement.sayRetirement({ circleId: C, address: OLD, reveal: {}, upTo: 'h-intro' }, { ban: false, asKept: true });
    const b = setup(stored);
    await b.retirement.sayRetirement({ circleId: C, address: OLD, reveal: {} }, { asKept: true, withEnd: true });
    expect([a.sent, e.sent, b.sent]).toEqual([[`retirement:${OLD}`], [`retirement:${OLD}`], [`retirement:${OLD}`]]);
  });

  it('the one resent as it stands on the lane brings its chain too, ahead of itself', async () => {
    const revoke = { body: { hash: 'r0', parentHash: 'h-intro', author: OLD, kind: 'address-revoke', subject: OLD, payload: { upTo: 'h-intro' } } };
    const { retirement, sent } = setup([...stored, revoke]);
    expect(await retirement.resendRetirement({ circleId: C, address: OLD })).toBe(true);
    expect(sent).toEqual(['h-intro', 'h-pk', 'h-join', 'r0']);
  });
});
