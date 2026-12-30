/**
 * A FOUNDING KEPT ACROSS A RESTART (foundingFacts.js `holdKept`, the household bot's circle: minted at its first boot,
 * its facts kept in its vault, founded at its first invite). The creation must say the facts the id was minted from:
 * the kept nonce AND the kept person key, never the key held now, which may have moved on since the mint.
 */
import { describe, it, expect } from 'vitest';
import { createFoundingFacts } from '../../src/v2/foundingFacts.js';
import { foundingGivesId, ceremonyCommitment } from '@onderling/core';

const AUTHORITY = 'A'.repeat(43);
const FOUNDER = 'F'.repeat(43);
const KEY_AT_MINT = { version: 1, pubKey: 'P'.repeat(43) };
const KEY_NOW = { version: 2, pubKey: 'Q'.repeat(43) };

describe('a founding kept across a restart', () => {
  it('held again from its kept facts: the same nonce, and the person key it was minted with', () => {
    const first = createFoundingFacts({ landed: () => [] });
    const m = first.mint({ founder: FOUNDER, authority: AUTHORITY, personKey: KEY_AT_MINT, prefix: 'house-' });
    expect(m.ok).toBe(true);
    const kept = { circleId: m.circleId, founder: FOUNDER, nonce: first.nonceOf(m.circleId, FOUNDER), personKey: KEY_AT_MINT };

    const next = createFoundingFacts({ landed: () => [] });   // the next start: nothing held
    expect(next.nonceOf(kept.circleId, FOUNDER)).toBeNull();
    expect(next.holdKept({ ...kept, authority: AUTHORITY })).toBe(true);
    expect(next.nonceOf(kept.circleId, FOUNDER)).toBe(kept.nonce);
    expect(next.heldPersonKeyOf(kept.circleId, FOUNDER), 'the key the id was minted with').toEqual(KEY_AT_MINT);
    expect(next.heldPersonKeyOf(kept.circleId, 'someone-else')).toBeNull();

    // why: with the key held NOW the facts no longer give the id, and the creation would fail its own check
    const commitment = ceremonyCommitment(AUTHORITY, { nonce: kept.nonce });
    expect(foundingGivesId(kept.circleId, { founder: FOUNDER, commitment, personKey: KEY_AT_MINT, nonce: kept.nonce })).toBe(true);
    expect(foundingGivesId(kept.circleId, { founder: FOUNDER, commitment, personKey: KEY_NOW, nonce: kept.nonce })).toBe(false);
  });

  it('kept facts that do not give the id are not held', () => {
    const f = createFoundingFacts({ landed: () => [] });
    const m = f.mint({ founder: FOUNDER, authority: AUTHORITY, personKey: KEY_AT_MINT, prefix: 'house-' });
    const nonce = f.nonceOf(m.circleId, FOUNDER);
    const next = createFoundingFacts({ landed: () => [] });
    expect(next.holdKept({ circleId: m.circleId, founder: FOUNDER, nonce, personKey: KEY_NOW, authority: AUTHORITY })).toBe(false);
    expect(next.holdKept({ circleId: m.circleId, founder: FOUNDER, nonce: 'another', personKey: KEY_AT_MINT, authority: AUTHORITY })).toBe(false);
    expect(next.nonceOf(m.circleId, FOUNDER)).toBeNull();
  });
});
