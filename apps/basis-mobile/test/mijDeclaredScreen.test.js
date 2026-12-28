// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * Mij = identity, ONE declared screen — web ≡ mobile. Both Me screens paint the declared actions (`meActions`) and
 * the declared blocks (`meBlocks`, filled by the shared `mijScreenBlocks`, painted by each shell's block painter),
 * plus the gear (Instellingen, the one door to the person's settings) and, behind the developer switch, Advanced.
 * Neither lists a section by hand: the identity fields and the location moved to the person's own editor, the overview
 * to Vandaag, every setting under the gear. RN cannot render under Vitest, so this reads the sources.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (p) => readFileSync(resolve(__dirname, p), 'utf8');
// comments describe; code decides
const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

const webHost = code(read('../../basis/web/v2/circleApp.js'));
const fnOf = (src, name) => { const at = src.indexOf(`function ${name}(`); return at < 0 ? '' : src.slice(at, src.indexOf('\n}\n', at)); };
const webProfile = code(read('../../basis/web/v2/personaPanel.js'));
const mobileProfile = code(read('../src/screens/v2/PersonaPanelSheet.js'));
const mobileReader = code(read('../src/screens/v2/useMeBlocks.js'));
const launcher = code(read('../src/screens/v2/CircleLauncherScreen.js'));

describe('Mij — one declared screen on both shells', () => {
  it('neither Me screen lists a section by hand', () => {
    for (const src of [webProfile, mobileProfile]) {
      expect(src).not.toMatch(/circle\.profile\.(identity|location|availability|sharedWithMe|blocked|version|overview_title|week_switch)\b/);
      expect(src).not.toMatch(/MIJ_OVERVIEW|plannedLines|plannedForMe|setMyHandle|setMyLocation|geocode/);
      expect(src).not.toMatch(/cc-profile__section/);
    }
  });

  it('both fill the declared blocks through the one helper and paint them with their block painter', () => {
    expect(fnOf(webHost, 'showPersonaPanel')).toMatch(/mijScreenBlocks\(/);
    expect(mobileReader).toMatch(/mijScreenBlocks\(/);
    // what the panel lists from them is the one projection, painted as rows in the shared window
    expect(fnOf(webHost, 'showPersonaPanel')).toMatch(/mePanelView\(/);
    expect(launcher).toMatch(/mePanelView\(/);
    expect(webProfile).toMatch(/paintWindow\(/);
    expect(mobileProfile).toMatch(/<PartWindow\b/);
  });

  it('both keep the declared actions; the settings and Advanced are behind the settings button, not in the panel', () => {
    expect(fnOf(webHost, 'showPersonaPanel')).toMatch(/meActionsFor\(basisManifest\)/);
    expect(launcher).toMatch(/meActionsMobile\(basisManifest\)/);
    for (const src of [webProfile, mobileProfile]) {
      expect(src).not.toMatch(/circle\.profile\.mydata['"]/);   // the old My data door is gone
      expect(src).not.toMatch(/circle\.advanced\.title/);
    }
  });



  it('the one name field and the location live in the person\'s own editor on both shells', () => {
    const webEditor = code(read('../../basis/web/v2/profileBasics.js'));
    expect(fnOf(webHost, 'openAboutMePanel')).toMatch(/renderProfileBasics\(/);
    const mobileEditor = code(read('../src/screens/v2/ProfileBasics.js'));
    expect(code(read('../src/screens/v2/CircleMijScreen.js'))).toMatch(/<ProfileBasics\b/);
    for (const src of [webEditor, mobileEditor]) expect(src).toMatch(/circle\.profile\.your_name[\s\S]*circle\.profile\.location/);
    // the name through the one shared save (both facts, as typed), the place by its own op
    for (const src of [fnOf(webHost, 'openAboutMePanel'), mobileEditor]) expect(src).toMatch(/saveYourName\([\s\S]*setMyLocation/);
  });
});
