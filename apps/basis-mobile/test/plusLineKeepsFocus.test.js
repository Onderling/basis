// @reads-source: RN screens have no test runtime, so their wiring is read as text
// THE "+" LINE KEEPS ITS FOCUS ON ENTER (walk 2026-12-29b, W6): Enter read the line and, by the platform's default for a
// one-line input, blurred it and closed the keyboard; the card was then seen dimmed, and the first tap on the line did
// not focus it (a second did). A line read with Enter now stays focused with its keyboard up, as a chat's line does and
// as the web's line does (Enter never blurs an input there): the next line is typed at once, nothing re-lays the card.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const modal = readFileSync(new URL('../src/screens/v2/VandaagPlusModal.js', import.meta.url), 'utf8');

describe('the phone\'s "+" line', () => {
  it('reads on Enter without blurring: submitBehavior="submit" on the line itself', () => {
    const input = modal.match(/<ThemedTextInput[^>]*testID="vandaag-plus-line"[^>]*\/>/s)?.[0] ?? '';
    expect(input).toMatch(/onSubmitEditing=\{read\}/);
    expect(input).toMatch(/submitBehavior="submit"/);
    expect(input).not.toMatch(/blurOnSubmit/);
  });
});
