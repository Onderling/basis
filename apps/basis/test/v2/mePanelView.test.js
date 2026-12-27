/**
 * THE ME PANEL'S ROWS — one projection (`mePanelView`, src/v2/personaPanel.js) both shells paint in the shared window:
 * the name as the window's title, a tab per persona when there are several, then rows that end in "›" (the
 * availability row has "Change" instead), and "Share my card" as the one primary button (design of 2026-12-24, §9 Me).
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { mePanelView, personaPanelModel } from '../../src/v2/personaPanel.js';
import { meActionsFor } from '../../src/v2/meActionProjection.js';
import { basisManifest } from '../../src/index.js';
import { initLocalisation, t as tr } from '../../src/localisation.js';

const t = (k, v) => tr(k, v, 'en');
beforeAll(async () => { await initLocalisation({ lng: 'en' }); });
const one = personaPanelModel({ held: [{ id: 'default' }] });
const two = personaPanelModel({ held: [{ id: 'default' }, { id: 'werk', name: 'Werk' }] });
const blocks = [
  { type: 'identityLine', status: 'ok', content: { name: 'Noa' } },
  { type: 'agents', status: 'ok', content: { items: [
    { kind: 'device', here: true, label: null }, { kind: 'device', here: false, label: 'laptop' }, { kind: 'bot', label: 'Huishoudbot' },
  ] } },
];
const actions = meActionsFor(basisManifest);

describe('the Me panel: one projection, both shells', () => {
  it('one persona: availability, name and personas, your devices; no tabs, no "which personas" row', () => {
    const v = mePanelView({ model: one, blocks, connected: true, actions, t });
    expect(v.title).toBe('Noa');
    expect(v.tabs).toEqual([]);
    expect(v.rows.map((r) => r.id)).toEqual(['availability', 'name', 'devices']);
    expect(v.rows[0]).toMatchObject({ label: 'Available, connected', change: 'Change', opens: false });
    expect(v.rows[1]).toMatchObject({ label: 'Name and personas', sub: 'Who you are, per circle', opens: true });
    expect(v.rows[2]).toMatchObject({ label: 'Your devices', sub: '2 devices, 1 helper', opens: true });
    expect(v.primary).toEqual({ id: 'share-contact', label: 'Share my card' });
  });

  it('several personas: a tab each, and the row for which personas the app shows', () => {
    const v = mePanelView({ model: two, blocks, actions, shown: ['default', 'werk'], t });
    expect(v.tabs.map((x) => x.label)).toEqual(['You', 'Werk']);
    expect(v.activeTab).toBe('default');
    expect(v.rows.map((r) => r.id)).toEqual(['availability', 'name', 'show-as', 'devices']);
    expect(v.rows[2]).toMatchObject({ label: 'Which personas the app shows', sub: 'All', opens: true });
    expect(mePanelView({ model: two, blocks, actions, shown: ['werk'], t }).rows[2].sub).toBe('Werk');
  });

  it('while the blocks load: the title is "Me" and the devices row has no count yet', () => {
    const v = mePanelView({ model: one, blocks: null, actions, t });
    expect(v.title).toBe('Me');
    expect(v.rows.find((r) => r.id === 'devices').sub).toBeNull();
  });

  it('no name yet says so; one device and no helper says only that', () => {
    const v = mePanelView({ model: one, blocks: [{ type: 'identityLine', content: { name: null } }, { type: 'agents', content: { items: [{ kind: 'device', here: true }] } }], actions, t });
    expect(v.title).toBe('No name yet');
    expect(v.rows.find((r) => r.id === 'devices').sub).toBe('1 device');
  });

  it('no word a person was not taught: no "tap to change"', () => {
    const v = mePanelView({ model: one, blocks, actions, t });
    for (const r of v.rows) expect(`${r.label} ${r.sub ?? ''}`).not.toMatch(/tap to change/);
  });
});
