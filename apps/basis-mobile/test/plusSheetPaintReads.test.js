// @reads-source: RN screens have no test runtime, so their wiring is read as text
// THE "+" SHEET READS WHILE IT SHOWS, AND BUILDS ITS DOOR ONCE TO PAINT: on the phone, every launcher render read the
// assistant's thread for a sheet that was closed (127 such reads in the first 75 s after a start), and each open render
// built the "+" door twice (its turns, its suggestions), 7-11 ms each.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

describe('the phone\'s "+" sheet', () => {
  it('reads its turns only while visible', () => {
    const modal = read('../src/screens/v2/VandaagPlusModal.js');
    expect(modal).toMatch(/const shownTurns = !visible \? \[\] :/);
  });
  it('paints from one door per render; an act keeps a door of its own', () => {
    const launcher = read('../src/screens/v2/CircleLauncherScreen.js');
    expect(launcher).toMatch(/const plusDoorToPaint = \(\) => \(plusPaintDoor \?\?= plusDoorNow\(\)\);/);
    expect(launcher).toMatch(/turns=\{\(asSelf\) => plusDoorToPaint\(\)\.turns\(/);
    expect(launcher).toMatch(/suggestFor=\{\(typed\) => plusDoorToPaint\(\)\.suggest\(/);
    expect(launcher).toMatch(/await plusDoorNow\(\)\.read\(line/);
  });
});
