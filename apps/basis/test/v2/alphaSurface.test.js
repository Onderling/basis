// The alpha surface switch: what the alpha paints is one list both shells read; hidden surfaces keep
// existing in the manifest (nothing deleted) but are not projected to either tab bar.
import { describe, it, expect } from 'vitest';
import { ALPHA_TABS, HIDDEN_TABS, alphaTabs, isAlphaTab, alphaViewModes, alphaViewMode, ALPHA_FALLBACK_TAB, HIDDEN_CIRCLE_ACTIONS, alphaActions, isAdvancedSetting, ADVANCED_SETTINGS } from '../../src/v2/alphaSurface.js';
import { circleActions, circleActionsMobile, circleActionRoster, gatedActions } from '../../src/v2/actionProjection.js';
import { DEFAULT_CIRCLE_POLICY, SETTINGS_ENUM_AXES } from '../../src/v2/circlePolicy.js';
import { circleTabs, circleTabsMobile, allManifestTabs } from '../../src/v2/tabProjection.js';
import { basisManifest } from '../../src/index.js';

describe('alphaSurface', () => {
  it('the manifest still declares every tab — hidden ones included (hide, never delete)', () => {
    const all = allManifestTabs(basisManifest).map((t) => t.id);
    for (const id of [...ALPHA_TABS, ...HIDDEN_TABS]) expect(all).toContain(id);
  });

  it('both shells project the same alpha tabs, in manifest order, without the hidden ones', () => {
    const web = circleTabs(basisManifest).map((t) => t.id);
    const mobile = circleTabsMobile(basisManifest).map((t) => t.id);
    // Vandaag (the screens tab) is the home since 2026-10-15; Mij left the bar on 2026-11-20 (the persona panel)
    expect(web).toEqual(['screens', 'circles', 'contacten']);
    expect(isAlphaTab('screens')).toBe(true);
    expect(mobile).toEqual(web);
    for (const id of HIDDEN_TABS) { expect(web).not.toContain(id); expect(isAlphaTab(id)).toBe(false); }
  });

  it('alphaTabs keeps order and drops unknowns; a hidden tab lands on the circles list', () => {
    expect(alphaTabs([{ id: 'nearby' }, { id: 'screens' }, { id: 'mij' }, { id: 'circles' }]).map((t) => t.id)).toEqual(['screens', 'mij', 'circles']);
    expect(alphaTabs(null)).toEqual([]);
    expect(ALPHA_FALLBACK_TAB).toBe('circles');
  });

  it('one view mode ⇒ no pill; a saved "screen" opens as chat', () => {
    expect(alphaViewModes()).toEqual(['chat']);
    expect(alphaViewMode('screen')).toBe('chat');
    expect(alphaViewMode('chat')).toBe('chat');
    expect(alphaViewMode(undefined)).toBe('chat');
  });

  it('the ⋯ menu is back · invite · settings · beheer · decisions on both shells; the manifest still declares the rest', () => {
    const web = circleActions(basisManifest, { policy: DEFAULT_CIRCLE_POLICY, platform: 'web' }).map((a) => a.id);
    const mobile = circleActionsMobile(basisManifest, { policy: DEFAULT_CIRCLE_POLICY }).map((a) => a.id);
    // beheer painted again since 2026-09-13; decisions since 2026-11-14 (the only door to a vote, a report and the
    // changes made without the vote: hidden, a circle that votes could never finish a removal)
    expect(web).toEqual(['back', 'invite', 'settings', 'admin', 'governance']);
    expect(mobile).toEqual(web);
    const declared = circleActionRoster(basisManifest).map((a) => a.id);
    for (const id of HIDDEN_CIRCLE_ACTIONS) expect(declared).toContain(id);
    // the gates still work beneath the trim: what a shell would paint once the alpha widens
    expect(gatedActions(basisManifest, { policy: DEFAULT_CIRCLE_POLICY, platform: 'web' }).map((a) => a.id)).toContain('viewAs');
    // `admin` is PAINTED since 2026-09-13 — it is the only place an admin removes a member or changes a
    // role, and hiding it left those reachable only through the assistant. `lists` stands in as the
    // hidden example now.
    expect(alphaActions([{ id: 'lists' }, { id: 'admin' }, { id: 'invite' }]).map((a) => a.id)).toEqual(['admin', 'invite']);
    expect(HIDDEN_CIRCLE_ACTIONS).not.toContain('governance');
  });

  it('what this circle has and the own part stay in view; every policy axis and the device controls are behind the fold', () => {
    for (const id of ['features', 'own', 'control:private-dm']) expect(isAdvancedSetting(id)).toBe(false);
    for (const axis of SETTINGS_ENUM_AXES) expect(ADVANCED_SETTINGS).toContain(`axis:${axis}`);
    for (const id of ['control:transport-mode', 'control:relay-endpoint', 'control:wake-nudges']) expect(isAdvancedSetting(id)).toBe(true);
  });
});

describe('Nearby is painted where the device has a local mesh (Frits 2026-10-18: mobile only, for now)', () => {
  it('no mesh (the browser today): no Nearby tab; a deep link lands on circles', async () => {
    const { MESH_TABS } = await import('../../src/v2/alphaSurface.js');
    expect(MESH_TABS).toContain('nearby');
    expect(alphaTabs([{ id: 'nearby' }, { id: 'circles' }]).map((t) => t.id)).toEqual(['circles']);
    expect(isAlphaTab('nearby')).toBe(false);
  });
  it('a device with a mesh (the phone): the Nearby tab is there', () => {
    expect(alphaTabs([{ id: 'nearby' }, { id: 'circles' }], { hasMesh: true }).map((t) => t.id)).toEqual(['nearby', 'circles']);
    expect(isAlphaTab('nearby', { hasMesh: true })).toBe(true);
  });
  it('the mobile tab projection carries it when the shell says it has a mesh', async () => {
    const { circleTabsMobile } = await import('../../src/v2/tabProjection.js');
    const { basisManifest } = await import('../../src/index.js');
    expect(circleTabsMobile(basisManifest).map((t) => t.id)).not.toContain('nearby');
    expect(circleTabsMobile(basisManifest, { hasMesh: true }).map((t) => t.id)).toContain('nearby');
  });
});
