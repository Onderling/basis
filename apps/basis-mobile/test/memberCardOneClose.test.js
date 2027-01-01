// @reads-source: the circle screen has no test runtime (src/screens is excluded), so its wiring is read as text.
/**
 * A member's card on the phone has ONE close. It opens in the phone's one window (PartWindow), whose ✕ closes it;
 * the card painted its own "close" in a bar above as well, so two closes stood one above the other. On web the card
 * is a page with one back (circleMemberCard.js), so there is nothing to change there.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const detail = read('../src/screens/v2/CircleDetailScreen.js');
const card = read('../src/screens/v2/CircleMemberCardScreen.js');

describe('a member card on the phone: one close', () => {
  it('opens in PartWindow, which closes it, and hands the card no close of its own', () => {
    const at = detail.indexOf('<PartWindow visible={!!memberCard}');
    expect(at).toBeGreaterThan(-1);
    expect(detail.slice(at, at + 200)).toMatch(/onClose=\{\(\) => setMemberCard\(null\)\}/);
    const el = detail.slice(detail.indexOf('<CircleMemberCardScreen', at), detail.indexOf('/>', detail.indexOf('onOpenThread=', at)));
    expect(el).not.toMatch(/\bonBack=/);
  });

  it('the card paints its close only when its host hands it one', () => {
    expect(card).toMatch(/typeof onBack === 'function' \? \(\s*<Pressable onPress=\{onBack\}[^>]*testID="circle-membercard-back"/);
  });
});
