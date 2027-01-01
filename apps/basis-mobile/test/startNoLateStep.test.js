// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * No late step after the start (2027-01-01, phone measurement of the start's release-like build): about a second
 * after Today faded in, the gear and the persona button popped into the header at once, and 0.15 s later the
 * "Refreshing…" row went and the list moved up. The phone reads its first screen before the agent is up, so what the
 * agent brings must come INTO a screen that already has its places:
 * - the header's two buttons stand from the first frame, as on the web (personaButton.js paints the button with "?"
 *   until the persona is read, and the gear beside it): the button's content changes, not the header;
 * - the refresh pip is out of the flow, as on the web (circle.css `.circle-screen__refreshing`, absolute top-right):
 *   when it goes, nothing under it moves.
 * RN cannot render under Vitest, so this reads the sources.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (p) => readFileSync(resolve(__dirname, p), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '');
const fnOf = (src, name) => { const at = src.indexOf(`function ${name}(`); return at < 0 ? '' : src.slice(at, src.indexOf('\n}\n', at)); };

describe('the header has its buttons from the first frame', () => {
  const frame = fnOf(read('../src/screens/v2/CircleLauncherScreen.js'), 'WithTabBar');
  it('the persona button is painted whether or not the persona is read yet (web twin: "?" until it is)', () => {
    expect(frame).toMatch(/<PersonaButton avatar=\{avatar \?\? NO_AVATAR\}/);
    expect(frame).not.toMatch(/\{avatar \? <PersonaButton/);
  });
  it('the settings button does not wait for the persona either', () => {
    expect(frame).toMatch(/\{typeof onSettings === 'function' \? <SettingsButton/);
    expect(frame).not.toMatch(/avatar && typeof onSettings/);
  });
  it('the web paints both with no avatar too', () => {
    const web = read('../../basis/web/v2/personaButton.js');
    expect(web).toMatch(/span\.textContent = avatar\?\.initials \?\? NO_PERSONA_INITIALS;/);
  });
  it('"no persona yet" is one shared mark on both shells, never an empty disc on one of them', () => {
    expect(read('../src/screens/v2/CircleLauncherScreen.js')).toMatch(/const NO_AVATAR = Object\.freeze\(\{ initials: NO_PERSONA_INITIALS \}\);/);
    expect(read('../src/screens/v2/PersonaButton.js')).toMatch(/avatar\.initials \?\? NO_PERSONA_INITIALS/);
    expect(read('../../basis/src/v2/personaAvatar.js')).toMatch(/export const NO_PERSONA_INITIALS = '\?';/);
  });
});

describe('a tap before the agent is up is answered', () => {
  it('a settings door that needs the agent says "still starting" instead of doing nothing', () => {
    const launcher = read('../src/screens/v2/CircleLauncherScreen.js');
    const door = launcher.slice(launcher.indexOf("if (d?.target?.kind !== 'op') return;"), launcher.indexOf("bundle?.callSkill?.('basis', d.target.opId"));
    expect(door).toMatch(/if \(!bundle\?\.callSkill\) \{/);
    // a failed boot says its own line (the shared bootFailureNotice), never "still starting" for good
    expect(door).toMatch(/const failed = bootFailureNotice\(bootFailure \?\? bootError\);/);
    expect(door).toMatch(/Alert\.alert\('', failed \? t\(failed\.key, failed\.params\) : t\('circle\.launcher\.still_starting'\)\);/);
  });
});

describe('the refresh pip moves nothing when it goes', () => {
  it('phone: the pip is placed absolutely, top-right, out of the flow (web twin: circle.css)', () => {
    const view = readFileSync(resolve(__dirname, '../src/screens/v2/CircleScreenView.js'), 'utf8');
    const style = view.match(/^\s+refreshing:\s+\{([^}]*)\}/m)?.[1] ?? '';
    expect(style).toMatch(/position: 'absolute'/);
    expect(style).toMatch(/top: 0/);
    expect(style).toMatch(/right: 0/);
    expect(style).not.toMatch(/margin/);
    const css = readFileSync(resolve(__dirname, '../../basis/web/v2/circle.css'), 'utf8');
    expect(css).toMatch(/\.circle-screen__refreshing \{\s*position: absolute;/);
  });
});
