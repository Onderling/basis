import { translatorOr } from '../locales/translatorOr.js';
import { presenceReading, presenceWords } from './mijWords.js';

/**
 * THE PERSONA PANEL — what the persona button (top right on every tab) opens, over the tab that is showing, on both
 * shells the same: a short view of who I am and how I show myself (the name with "Aanpassen", "Deel mijn kaart", my
 * devices and helpers: the manifest's `meActions` and `meBlocks`, filled by `mijScreenBlocks`).
 *
 * With more than one persona on the device the panel has one tab per persona, the general self first; the tab picks
 * whose name and devices the short view shows (the materializer's `mijSelf`). The "Laat zien als" switcher (which
 * personas the app shows: `screen-set-personas`, `switcherModel`) is kept as a door from the panel, so its function is
 * not lost: a tab says whose panel this is, the switcher says what the app shows. With one persona: no tabs, no door.
 */

/**
 * @param {object} a
 * @param {Array<{id: string, name?: string|null}>} a.held   this device's selves (`personasHere`)
 * @param {string|null} [a.selected]   the tab the person picked; one no longer held falls back to the general self
 * @returns {{ tabs: Array<{id: string, name: string|null, nameKey?: string, active: boolean}>, selected: string,
 *   mijSelf: {id: string, name: string|null}|null, showAs: boolean }}
 */
export function personaPanelModel({ held = [], selected = null } = {}) {
  const selves = (Array.isArray(held) ? held : []).filter((p) => p && typeof p.id === 'string' && p.id);
  const general = selves.find((p) => p.id === 'default');
  const ordered = general ? [general, ...selves.filter((p) => p !== general)] : selves;
  const sel = ordered.some((p) => p.id === selected) ? selected : (ordered[0]?.id ?? 'default');
  const many = ordered.length > 1;
  const tabs = many
    ? ordered.map((p) => ({ id: p.id, name: p.id === 'default' ? null : (p.name ?? p.id), ...(p.id === 'default' ? { nameKey: 'circle.switcher.you' } : {}), active: p.id === sel }))
    : [];
  const picked = ordered.find((p) => p.id === sel);
  return {
    tabs,
    selected: sel,
    mijSelf: sel !== 'default' && picked ? { id: picked.id, name: picked.name ?? null } : null,
    showAs: many,
  };
}

/**
 * THE ME PANEL'S ROWS — what the persona panel lists, in order, with its words: one projection both shells paint in the
 * shared window (web: personaPanel.js with paintWindow; the phone: PersonaPanelSheet with PartWindow). The design of
 * 2026-12-24 (Me): the name as the window's title, a tab per persona when there are several, then
 *   availability — the presence now in words, with "Change" (a row that is changed in place, not opened)
 *   name         — "Name and personas" ›, the person's own editor
 *   show-as      — "Which personas the app shows" › (only with several personas: the switcher)
 *   devices      — "Your devices" ›, one row with the count; the list itself is under the gear (Devices)
 * and the declared Me actions (`meActions`) below, the first one the window's primary button ("Share my card").
 * The name and the counts come from the declared Me blocks (`meBlocks`: the identity line, the agents), as the
 * materializer filled them; `blocks` null = still loading (the title is "Me", the count waits).
 *
 * @param {object} a
 * @param {ReturnType<typeof personaPanelModel>} a.model
 * @param {Array<object>|null} [a.blocks]   the materialized Me blocks (`mijScreenBlocks`)
 * @param {object|null} [a.availability]   the stored availability record
 * @param {boolean} [a.connected]
 * @param {number} [a.now]
 * @param {string[]|null} [a.shown]   the selves the app shows now (`activeSelves`); null = all
 * @param {Array<{id: string, labelKey: string}>} [a.actions]   the declared Me actions (`meActionsFor`)
 * @param {(k: string, v?: object) => string} a.t
 */
export function mePanelView({ model, blocks = null, availability = null, connected = false, now = Date.now(), shown = null, actions = [], t } = {}) {
  const tr = translatorOr(t, 'personaPanel.js');
  const m = model ?? personaPanelModel();
  const list = Array.isArray(blocks) ? blocks : null;
  const identity = list?.find((b) => b?.type === 'identityLine') ?? null;
  const agents = list?.find((b) => b?.type === 'agents') ?? null;
  const name = typeof identity?.content?.name === 'string' && identity.content.name.trim() ? identity.content.name.trim() : null;
  const title = name ?? (list ? tr('circle.profile.no_name_yet') : tr('circle.profile.title'));
  const tabs = m.tabs.map((tab) => ({ id: tab.id, label: tab.nameKey ? tr(tab.nameKey) : (tab.name ?? tab.id) }));
  const rows = [
    { id: 'availability', label: firstUpper(presenceWords(presenceReading(availability, { now, connected }), { t: tr })),
      sub: tr('circle.persona_panel.availability_sub'), change: tr('circle.persona_panel.change'), opens: false },
    { id: 'name', label: tr('circle.persona_panel.name_row'), sub: tr('circle.persona_panel.name_row_sub'), opens: true },
  ];
  if (m.showAs) rows.push({ id: 'show-as', label: tr('circle.switcher.title'), sub: shownWords(tabs, shown, tr), opens: true });
  rows.push({ id: 'devices', label: tr('circle.persona_panel.devices_row'), sub: agents ? devicesWords(agents.content?.items ?? [], tr) : null, opens: true });
  const declared = (Array.isArray(actions) ? actions : []).filter((a) => a && a.id && a.labelKey);
  const [first, ...rest] = declared;
  return {
    title,
    tabs,
    activeTab: m.tabs.length ? m.selected : null,
    rows,
    primary: first ? { id: first.id, label: tr(first.labelKey) } : null,
    more: rest.map((a) => ({ id: a.id, label: tr(a.labelKey) })),
  };
}

const firstUpper = (s) => (s ? s.charAt(0).toLocaleUpperCase() + s.slice(1) : s);

// which selves the app shows, in words: "All" when every one is shown, else their names
function shownWords(tabs, shown, tr) {
  const on = Array.isArray(shown) ? shown : null;
  if (!on || tabs.every((x) => on.includes(x.id))) return tr('circle.switcher.all');
  return tabs.filter((x) => on.includes(x.id)).map((x) => x.label).join(', ');
}

// the devices row's count: "2 devices, 1 helper" (a companion and a linked bot are helpers); no helper, only the devices
function devicesWords(items, tr) {
  const devices = items.filter((r) => r?.kind === 'device').length;
  const helpers = items.filter((r) => r?.kind === 'companion' || r?.kind === 'bot').length;
  const d = tr('circle.persona_panel.devices_count', { count: devices });
  return helpers ? `${d}, ${tr('circle.persona_panel.helpers_count', { count: helpers })}` : d;
}
