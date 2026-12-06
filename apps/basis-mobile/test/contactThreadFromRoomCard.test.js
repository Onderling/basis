// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * A CARD SHARED IN THE ROOM OPENS THE CONTACTS LIST'S ROW, AND THE THREAD SAYS SO. The room-card path set a row by
 * hand (a name, a key and an address), so the thread's ⋯ lacked what the person's card said, as the other openers did
 * before they went through `openContactThreadById`. Its "X shared how to reach you" line was pushed to the reply inbox
 * before the thread was mounted to hear it, so it went nowhere; the web puts the line into the thread. Now the line
 * opens WITH the thread (its seed), and a seeded thread still shows its history above it.
 * (mobile screens cannot render under vitest, so this pins the source.)
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const launcher = read('../src/screens/v2/CircleLauncherScreen.js');
const thread = read('../src/screens/v2/ContactThreadScreen.js');
const reachEffect = () => {
  const at = launcher.indexOf('bundle?.nearbyRoom?.subscribeToReach');
  expect(at, 'the room-card subscription is gone').toBeGreaterThan(-1);
  return launcher.slice(at, launcher.indexOf('}, [', at));
};

describe('mobile: a card shared in the room opens the contact thread', () => {
  it('through the contacts list row, never a hand row', () => {
    const body = reachEffect();
    expect(body).toMatch(/openContactThreadById\(r\.contactId,/);
    expect(body).not.toMatch(/setContactThread\(/);
  });

  it('with the "shared how to reach you" line in the thread, not pushed before it is mounted', () => {
    const body = reachEffect();
    expect(body).toMatch(/seed: \[[^\]]*circle\.nearbyScreen\.reach_received/);
    expect(body).not.toMatch(/pushContactReply\(/);
  });

  it('a seeded thread still shows its history, above the seeded lines', () => {
    expect(thread).toMatch(/prev\.length > seeded \? prev : \[\.\.\.fromDisk, \.\.\.prev\]/);
  });
});
