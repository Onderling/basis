/**
 * Vandaag and its customise sheet on the phone (web twin: apps/basis/test/v2/vandaagSweep.dom.test.js): the trigger
 * says "Aanpassen" rather than a bare ⋯, the customise window is the kit's window painted as drawn (the pages as tabs
 * first, one line per block opening its choices, a short choice for a few options, "Circles" as a row, Remove in red,
 * Undo and Remove page in the foot), the onboarding card's "Begrepen" is a text link and the strip has no "meer", an
 * empty block is plain text, and the persona button is named the persona button, with the settings button beside it. RN cannot render under
 * Vitest, so this reads the source.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PERSONA_BUTTON, PERSONA_BUTTON_CLEARANCE } from '../src/screens/v2/fab.js';

const read = (f) => readFileSync(resolve(__dirname, `../src/screens/v2/${f}`), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '');
const launcher = read('CircleLauncherScreen.js');
const sheet = read('VandaagCustomiseModal.js');
const view = read('CircleScreenView.js');
const profile = read('useMeBlocks.js');

describe('Vandaag on the phone', () => {
  it('the customise trigger is the word, not ⋯: a ghost text button at the foot of the page, after the blocks', () => {
    expect(launcher).toMatch(/<Btn variant="ghost" onPress=\{\(\) => setCustomiseOpen\(true\)\} testID="vandaag-customise"\s+label=\{t\('circle\.vandaag\.customise'\)\}/);
    expect(launcher).not.toMatch(/: '⋯'\}/);
    const blocks = launcher.indexOf('<CircleScreenView blocks={screenViewBlocks}');
    expect(launcher.indexOf('testID="vandaag-customise"', blocks), 'under the blocks, not under the date').toBeGreaterThan(blocks);
  });
  it('a block opened whole has the ordinary back link, named for Today (web twin)', () => {
    expect(launcher).toMatch(/testID="vandaag-more-back">\s*<Text[^>]*>\{backText\(t\('circle\.tab\.vandaag'\)\)\}/);
  });
  it('an empty block is its label and one grey line (blockEmptyParts, shared); the set-up strip has no box around it', () => {
    expect(view).toMatch(/const \{ label, line \} = blockEmptyParts\(block, t\);/);
    expect(view).toMatch(/<Text style=\{styles\.blockTitle\}>\{label\}<\/Text>\s*<Text style=\{styles\.blockEmptyText\}>\{line\}<\/Text>/);
    expect(view).toMatch(/block_onboarding: \{ padding: 0, borderWidth: 0, backgroundColor: 'transparent' \}/);
  });
  it('the customise window: the kit\'s window, as drawn, painted from the shared model', () => {
    // the kit's window (✕, outside, back, swipe), no Modal or Done of its own
    expect(sheet).toMatch(/<PartWindow visible title=\{t\('circle\.vandaag\.customise_title'\)\}/);
    expect(sheet).not.toMatch(/<Modal\b/);
    expect(sheet).not.toMatch(/circle\.vandaag\.done/);
    // the pages first, as tabs, "+ New page" last; the declared sections in order
    expect(sheet).toMatch(/sectionsOf\('vandaagCustomise'\)/);
    expect(sheet.indexOf("'customise-page': ()")).toBeLessThan(sheet.indexOf("'customise-blocks': ()"));
    expect(sheet).toMatch(/model\.pages\.map\([\s\S]*?circle\.vandaag\.new_page_tab/);
    // a control is painted by the form the shared model gives it
    expect(sheet).toMatch(/c\.form === 'pick'[\s\S]*?<ShortChoice /);
    expect(sheet).toMatch(/c\.form === 'text'/);
    expect(sheet).toMatch(/circlesWords\(c\.value, c\.options, t\)/);
    // one block open at a time; its Remove is the danger shape with its word (never a text button); the foot holds Undo
    // and Remove page
    expect(sheet).toMatch(/const isOpen = openId === b\.blockId;/);
    // a block just added opens, as on web
    expect(sheet).toMatch(/model\.blocks\.length > openAfter \? model\.blocks\[model\.blocks\.length - 1\]\.blockId : open/);
    expect(sheet).toMatch(/setOpenAfter\(model\.blocks\.length\); onAct\?\.\('add'/);
    expect(sheet).toMatch(/<Btn variant="danger" label=\{t\('circle\.vandaag\.remove_from_page'\)\}/);
    expect(sheet).not.toMatch(/variant="ghost" danger/);
    expect(sheet).toMatch(/const actions = [\s\S]*?customise-undo[\s\S]*?variant="danger" label=\{t\('circle\.vandaag\.remove_page'\)\}/);
  });
  it('the cards outside the fold stand above the closed line, always painted; both shells ask the agent if the words are here', () => {
    const standing = view.indexOf('{standing.map(onbCard)}');
    expect(standing).toBeGreaterThan(0);
    expect(standing).toBeLessThan(view.indexOf('testID="onb-strip"'));
    expect(view).toMatch(/\{\(open \? cards : \[\]\)\.map\(onbCard\)\}/);
    const web = readFileSync(resolve(__dirname, '../../basis/web/v2/circleApp.js'), 'utf8');
    for (const src of [launcher, web]) expect(src).toMatch(/keyCardPending\(onboardingFlags, \{ wordsHere: \(\) => \S+\?\.recoveryWordsHere\?\.\(\) \}\)/);
  });
  it('the onboarding card: Begrepen a text link; no "meer" under the strip; an empty block no grey box', () => {
    expect(view).toMatch(/onboarding_intro_dismiss" a=\{\{ kind: 'intro-seen' \}\} variant="ghost"/);
    expect(view).toMatch(/typeof onMore === 'function' && blockOpensWhole\(block\)/);
    expect(view).not.toMatch(/blockEmpty: *\{ backgroundColor: theme\.color\.paper2/);
  });
  it('the persona button: named the persona button, and the settings button beside it', () => {
    // named with the availability its ring shows (PersonaButton.js), so the colour is never the only signal
    expect(read('PersonaButton.js')).toMatch(/accessibilityLabel=\{personaButtonLabel\(availability, \{ connected, t \}\)\} testID="persona-button"/);
    expect(launcher).toMatch(/accessibilityLabel=\{t\('circle\.persona_button\.settings'\)\} testID="settings-button"/);
    expect(PERSONA_BUTTON_CLEARANCE).toBeGreaterThan(PERSONA_BUTTON.top + PERSONA_BUTTON.size);
  });
});

describe('"Nieuw voor jou" on the phone (web twin: walk-for-you.spec.js)', () => {
  const web = readFileSync(resolve(__dirname, '../../basis/web/v2/circleApp.js'), 'utf8');
  it('the painter, its two acts, and the launcher asking for it with the turns and the window', () => {
    expect(view).toMatch(/case 'forYou':\s+body = renderForYou\(/);
    expect(view).toMatch(/kind: 'for-you-open', row/);
    expect(view).toMatch(/kind: 'for-you-read', rows: \[row\]/);
    expect(view).toMatch(/kind: 'for-you-read', rows: items/);
    expect(launcher).toMatch(/\.\.\.forYouHostOpsNow\(\),\s*forYou: true/);
    expect(launcher).toMatch(/t, turns: forYouRef\.current\.turns/);
    // the banner reads the same rows on both shells (the shared driver; each shell only paints)
    expect(launcher).toMatch(/createBannerDriver\(\{\s*readRows: \(\) => forYouRows\(forYouHostOpsNow\(\), \{ fold: false \}\)/);
    expect(web).toMatch(/createBannerDriver\(\{\s*readRows: \(\) => forYouRows\(forYouHostOps\(\), \{ fold: false \}\)/);
    expect(launcher).toMatch(/a\?\.kind === 'for-you-open'/);
    expect(launcher).toMatch(/a\?\.kind === 'for-you-read'.*readMarks\.markRows/);
    // the same acts on web
    expect(web).toMatch(/action\?\.kind === 'for-you-open'/);
    expect(web).toMatch(/action\?\.kind === 'for-you-read'/);
  });
});
