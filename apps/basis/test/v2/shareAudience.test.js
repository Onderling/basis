/**
 * `shareAudience` — who a share into another circle is granted to, decided once for every shell: the recipients
 * named, else the one named, else the TARGET circle's members now; nothing when nobody is named and the roster
 * cannot be read. The phone's wrapper and web's both call it (shell-seams: share-audience).
 */
import { describe, it, expect } from 'vitest';
import { shareAudience, shareAudienceKeys, circleAudienceWebids, shareFailureKey, shareFailureParams, shareWhoNames } from '../../src/v2/circleShare.js';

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

describe('circleAudienceWebids: the default audience is the people, not the bots', () => {
  it('leaves a member of kind function out', () => {
    const roster = { members: [{ webid: 'did:bob' }, { webid: 'did:bot', kind: 'function' }, { webid: 'did:cora' }] };
    expect(circleAudienceWebids(roster)).toEqual(['did:bob', 'did:cora']);
  });
});

describe('a refused share says who', () => {
  const rosters = async () => [{ members: [{ webid: 'did:dirk', handle: 'Dirk' }] }];
  it('no sealing key: its own words, naming them by their name in the target circle', async () => {
    // a key-like id is never shown as a name: it counts as one more
    const r = await shareWhoNames({ ok: false, error: 'share-recipient-no-key', missing: ['did:dirk', 'z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK'] }, { toCircleId: 'B', rostersOf: rosters });
    expect(shareFailureKey(r)).toBe('circle.share.no_key');
    expect(shareFailureParams(r)).toEqual({ error: 'share-recipient-no-key', who: 'Dirk (+1)' });
  });
  it('nobody with a name to show: the sentence says someone', async () => {
    const r = await shareWhoNames({ ok: false, error: 'share-recipient-no-key', missing: ['z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK'] }, { toCircleId: 'B', rostersOf: async () => [] });
    expect(shareFailureKey(r)).toBe('circle.share.error.share_recipient_no_key');
    const s = await shareWhoNames({ ok: false, error: 'share-grant-failed', stillGranted: ['z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK'] }, { toCircleId: 'B', rostersOf: async () => [] });
    expect(shareFailureKey(s)).toBe('circle.share.still_granted_someone');
  });
  it('a grant that could not be taken back: who may still see it', async () => {
    const r = await shareWhoNames({ ok: false, error: 'share-grant-failed', stillGranted: ['did:dirk'] }, { toCircleId: 'B', rostersOf: rosters });
    expect(shareFailureKey(r)).toBe('circle.share.still_granted');
    expect(shareFailureParams(r).who).toBe('Dirk');
  });
  it('a reply naming nobody comes back as it was', async () => {
    const r = { ok: false, error: 'posture-floor' };
    expect(await shareWhoNames(r, { toCircleId: 'B', rostersOf: rosters })).toBe(r);
    expect(shareFailureParams(r)).toEqual({ error: 'posture-floor' });
  });
});
