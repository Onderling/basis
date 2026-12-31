/**
 * `shareAudience` — who a share into another circle is granted to, decided once for every shell: the recipients
 * named, else the one named, else the TARGET circle's members now; nothing when nobody is named and the roster
 * cannot be read. The phone's wrapper and web's both call it (shell-seams: share-audience).
 */
import { describe, it, expect } from 'vitest';
import { shareAudience } from '../../src/v2/circleShare.js';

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
