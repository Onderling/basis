// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * The Me screen and the member card, as a phone walk found them (2026-10-08):
 *   - Handle / Display name sat EMPTY for seconds after opening Me, editable, with Save live — what someone typed
 *     there was overwritten when the profile landed. The fields and Save now wait for the profile's answer.
 *   - The "Me" title (and everything scrolled) drew under the status bar.
 *   - The member card — a sheet over the Members tab — said "← circles" but only closed the sheet.
 *   (The identity fields moved to the person's own editor, `ProfileBasics.js`, on 2026-10-15 — the wait moved with
 *   them; the two pointers into personas went, as the fields now sit in the persona editor itself.)
 *
 * `src/screens/**` cannot be rendered under vitest, so this pins the WIRING as source text.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const ME = read('../src/screens/v2/PersonaPanelSheet.js');
const BASICS = read('../src/screens/v2/ProfileBasics.js');
const CARD = read('../src/screens/v2/CircleMemberCardScreen.js');
const en = JSON.parse(read('../../basis/src/locales/circle.en.json'));
const nl = JSON.parse(read('../../basis/src/locales/circle.nl.json'));

describe('Me — the identity fields wait for the profile', () => {
  it('the profile is marked loaded only on an answer from getMyProfile', () => {
    expect(BASICS).toMatch(/const \[profileLoaded, setProfileLoaded\] = useState\(false\)/);
    expect(BASICS).toMatch(/if \(prof\) setProfileLoaded\(true\)/);
  });
  it('the one name field ("Your name") is editable only once loaded; no handle field beside it', () => {
    expect(BASICS).toMatch(/testID="profile-name"/);
    expect(BASICS).not.toMatch(/testID="profile-handle"|testID="profile-display"/);
    expect((BASICS.match(/editable=\{profileLoaded\}/g) ?? []).length).toBe(1);
  });
  it('the save goes through the shared "Your name" save, never the two pinboard ops by hand', () => {
    expect(BASICS).toMatch(/saveYourName\(name, \{ callSkill, profile \}\)/);
    expect(BASICS).not.toMatch(/setMyHandle|setMyDisplayName/);
  });
  it('Save is disabled until loaded (and while saving)', () => {
    expect(BASICS).toMatch(/disabled=\{!profileLoaded \|\| busy\}/);
  });
});

describe('Me — the panel is the phone\'s one window (a sheet from the bottom), never under the status bar', () => {
  it('is the shared window, painted from the shared projection, not a full screen', () => {
    expect(ME).not.toMatch(/paddingTop: insets\?\.top/);
    expect(ME).toMatch(/<PartWindow\b/);
    expect(read('../src/screens/v2/CircleLauncherScreen.js')).toMatch(/<PersonaPanelSheet visible=\{panelOpen\} view=\{panelView\}/);
  });
});

describe('the member card closes, it does not claim to go to the circles', () => {
  it('uses the close label, in both languages', () => {
    expect(CARD).toMatch(/t\('circle\.membercard_close'\)/);
    expect(CARD).not.toMatch(/t\('circle\.back'\)/);
    expect(en.membercard_close?.text).toBe('Close');
    expect(nl.membercard_close?.text).toBe('Sluiten');
  });
});
