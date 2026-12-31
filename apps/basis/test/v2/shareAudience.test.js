/**
 * `shareAudience` — who a share into another circle is granted to, decided once for every shell: the recipients
 * named, else the one named, else the TARGET circle's members now; nothing when nobody is named and the roster
 * cannot be read. The phone's wrapper and web's both call it (shell-seams: share-audience).
 */
import { describe, it, expect } from 'vitest';
import { shareAudience, shareAudienceKeys } from '../../src/v2/circleShare.js';

const membersOf = async (id) => (id === 'B' ? ['did:bob', 'did:cora'] : null);

describe('shareAudience', () => {
  it('named recipients come first, then the one named', async () => {
    expect(await shareAudience({ recipients: ['did:x'], recipient: 'did:y', toCircleId: 'B', membersOf })).toEqual(['did:x']);
    expect(await shareAudience({ recipient: 'did:y', toCircleId: 'B', membersOf })).toEqual(['did:y']);
  });
  it('with nobody named, the target circle\'s members now', async () => {
    expect(await shareAudience({ toCircleId: 'B', membersOf })).toEqual(['did:bob', 'did:cora']);
    expect(await shareAudience({ recipients: [], toCircleId: 'B', membersOf })).toEqual(['did:bob', 'did:cora']);
  });
  it('an unreadable or empty roster, or no roster read at all, is nobody decided here', async () => {
    expect(await shareAudience({ toCircleId: 'C', membersOf })).toBeUndefined();
    expect(await shareAudience({ toCircleId: 'B' })).toBeUndefined();
    expect(await shareAudience({ toCircleId: 'B', membersOf: async () => [] })).toBeUndefined();
  });
});

describe('shareAudienceKeys', () => {
  const pod = [{ webId: 'did:bob', publicKey: 'K-bob-pod' }];
  const pinboard = { members: [{ webid: 'did:bob', sealingPublicKey: 'K-bob-pin' }, { webid: 'did:cora', sealingPublicKey: 'K-cora' }] };
  it('reads each key from the rosters in order, one entry per person in their order', async () => {
    const keys = await shareAudienceKeys({ who: ['did:cora', 'did:bob'], toCircleId: 'B', rostersOf: async () => [pod, pinboard] });
    expect(keys).toEqual(['K-cora', 'K-bob-pod']);
  });
  it('a person no roster knows stays a gap, so the next person\'s key never lands on them', async () => {
    const keys = await shareAudienceKeys({ who: ['did:dan', 'did:cora'], toCircleId: 'B', rostersOf: async () => [pinboard] });
    expect(keys).toEqual([null, 'K-cora']);
  });
  it('nobody, or no rosters, is no keys', async () => {
    expect(await shareAudienceKeys({ who: undefined, toCircleId: 'B', rostersOf: async () => [pinboard] })).toEqual([]);
    expect(await shareAudienceKeys({ who: ['did:bob'], toCircleId: 'B', rostersOf: async () => { throw new Error('x'); } })).toEqual([null]);
  });
});
