// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * EVERY WAY INTO A CONTACT THREAD OPENS THE SAME ROW. The contacts list's row carries what the person's card said
 * (their NKN address, points, persona), and the thread's ⋯ offers "NKN for this person" from it. A thread opened from
 * a reply or a person tap in a circle used to set the row it was handed, a name and a key, so the ⋯ lacked the NKN
 * choice there. Each opener now goes through `openContactThreadById`, which reads the contacts list's row.
 * (mobile screens cannot render under vitest, so this pins the source.)
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const launcher = read('../src/screens/v2/CircleLauncherScreen.js');

describe('mobile: a contact thread is opened through the contacts list row', () => {
  it('every onOpenContact handed to a screen opens by id, none sets the thread row it was given', () => {
    // a prop handed straight on (onOpenContact={onOpenContact}) is the same opener one level down
    const openers = (launcher.match(/onOpenContact=\{[^\n]*/g) ?? []).filter((l) => !/^onOpenContact=\{onOpenContact\}/.test(l));
    expect(openers.length).toBeGreaterThan(1);
    for (const line of openers) {
      expect(line, line).toMatch(/openContactThreadById\(/);
      expect(line, line).not.toMatch(/setContactThread\(/);
    }
  });

  it('the thread row is the shared rule (threadRowFor): the list row wins, what the opener handed stays under it', () => {
    expect(launcher).toMatch(/threadRowFor\(rows, contactId, handed \?\? \{ contactId, name \}\)/);
    // a reply from someone not in the list keeps its key and address: the circle opener hands its whole row
    expect(launcher).toMatch(/onOpenContact=\{\(c\) => openContactThreadById\(c\?\.contactId, \{ handed: c \}\)\}/);
  });
});
