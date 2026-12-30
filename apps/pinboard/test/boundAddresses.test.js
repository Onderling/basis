/**
 * EVERY ADDRESS THE FOLD EVER BOUND (`boundAddressesOf`): what the ask-back asks against. A removed member's address
 * stays known (their redemption is still in the trail), and so does a retired or revoked one; an address only an
 * announcement brought is not bound, so a newcomer who announced himself is still asked.
 */
import { describe, it, expect } from 'vitest';
import { boundAddressesOf } from '../src/lib/deriveRoster.js';

const redemption = (source) => ({ id: `r-${source.redeemedBy}`, source: { groupId: 'g', ...source } });

describe('every address a circle\'s fold ever bound', () => {
  it('names founders, joiners, the admin a joiner recorded, address statements, joins, retirements and row addresses', () => {
    const bound = boundAddressesOf({
      founderWebids: ['ann'], founderFacts: { ann: { groupId: 'g', circleAddress: 'a-ann' } },
      redemptions: [
        redemption({ redeemedBy: 'cas', circleAddress: 'a-cas', circleAddresses: [{ address: 'a-cas-2' }], confirmedBy: 'ann', confirmedByCircleAddress: 'a-ann-seen' }),
        redemption({ redeemedBy: 'dirk', circleAddress: 'a-dirk-removed' }),
      ],
      spineStatements: [
        { kind: 'address', author: 'cas', subject: 'cas', payload: { address: 'a-cas-3', proof: 'p' } },
        { kind: 'join', author: 'ann', subject: 'eva', payload: { circleAddress: 'a-eva' } },
        { kind: 'address-revoke', author: 'cas', subject: 'a-cas-old' },
      ],
      ceremonyRetirements: [{ kind: 'address-revoke', author: 'ann', subject: 'a-ann-old' }],
      rows: [{ webid: 'cas', circleAddress: 'a-cas', retiredAddresses: [{ address: 'a-cas-older' }] }],
    });
    expect(new Set(bound)).toEqual(new Set(['a-ann', 'a-cas', 'a-cas-2', 'a-ann-seen', 'a-dirk-removed', 'a-cas-3', 'a-eva', 'a-cas-old', 'a-ann-old', 'a-cas-older']));
  });

  it('does not count what only an announcement brought', () => {
    expect(boundAddressesOf({ redemptions: [redemption({ redeemedBy: 'bob', circleAddress: 'a-bob', channel: 'announce' })] })).toEqual([]);
  });
});
