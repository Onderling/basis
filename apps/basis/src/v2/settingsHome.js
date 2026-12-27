/**
 * The person's settings behind the settings button (the gear beside the persona button, on every tab), projected from the manifest's one declaration (`settingsGroups`, `settingsBands`) for
 * both shells: the home's labelled bands and their rows (groups, the door to the circles' own settings, the other doors), a group's sections in their
 * declared order, and the set of section ids that live under the gear — the old My data page paints none of those.
 * Pure: no shell lists a section by hand, and the order, kinds and custody marks are the manifest's.
 */

const groupsOf = (manifest) => (Array.isArray(manifest?.settingsGroups) ? manifest.settingsGroups : []);
const bandsOf = (manifest) => (Array.isArray(manifest?.settingsBands) ? manifest.settingsBands : []);

/**
 * What a home row opens, said once for both shells: a group's screen, the circle chooser, the developer tool, or
 * another door (an op or a view the host routes).
 */
const opensOf = (g) => {
  if (g?.id === 'per-circle') return 'per-circle';
  if (g?.kind === 'door' && g.target?.kind === 'nav' && g.target.to === 'advanced') return 'advanced';
  if (g?.kind === 'door') return 'door';
  return 'group';
};

/**
 * @param {object} manifest
 * @param {{developer?: boolean}} [opts]   developer: the developer switch is on (a `developerOnly` band shows)
 * @returns {{ bands: Array<{id: string, labelKey: string, rows: Array<{id: string, labelKey: string, opens: 'group'|'per-circle'|'advanced'|'door', target?: object}>}>,
 *   groups: Array<{id: string, labelKey: string, sections: Array<{id: string, kind: string, custody: boolean, target?: object}>}>,
 *   perCircle: {id: string, labelKey: string, target: object}|null, doors: Array<{id: string, labelKey: string, target: object}> }}
 *   `bands` is what the home paints, in order, each under its label; `groups`, `perCircle` and `doors` are the same
 *   rows by kind (a group's screen paints from `groups`). The developer tool is never one of `doors`.
 */
export function settingsHomeFor(manifest, { developer = false } = {}) {
  const groups = [];
  let perCircle = null;
  const doors = [];   // the other doors (each an op or a view): help, the introduction, feedback, the copy-log report
  const declared = bandsOf(manifest);
  const shown = new Set(declared.filter((b) => developer || b?.developerOnly !== true).map((b) => b.id));
  const bands = declared.filter((b) => shown.has(b.id)).map((b) => ({ id: b.id, labelKey: b.labelKey, rows: [] }));
  for (const g of groupsOf(manifest)) {
    const opens = opensOf(g);
    if (declared.length && !shown.has(g?.band)) continue;
    bands.find((b) => b.id === g?.band)?.rows.push({ id: g.id, labelKey: g.labelKey, opens, ...(g.target ? { target: g.target } : {}) });
    if (opens === 'per-circle') { perCircle = { id: g.id, labelKey: g.labelKey, target: g.target }; continue; }
    if (opens === 'advanced') continue;
    if (opens === 'door') { doors.push({ id: g.id, labelKey: g.labelKey, target: g.target }); continue; }
    groups.push({
      id: g.id,
      labelKey: g.labelKey,
      sections: (g.sections ?? []).map((s) => ({ id: s.id, kind: s.kind, custody: s.custody === true, ...(s.target ? { target: s.target } : {}) })),
    });
  }
  return { bands: bands.filter((b) => b.rows.length > 0), groups, perCircle, doors };
}

/**
 * The bands the settings home paints, for a host that gives some of the row acts: a row whose act the host did not
 * give is left out, a band left empty goes, and the developer band shows only when the host gives the developer tool
 * (it does with the developer switch on). Both shells paint exactly this.
 * @param {object} manifest
 * @param {{group?: any, 'per-circle'?: any, advanced?: any, door?: any}} acts   the acts the host gives (truthy = given)
 */
export function settingsHomeBands(manifest, acts = {}) {
  return settingsHomeFor(manifest, { developer: !!acts.advanced }).bands
    .map((b) => ({ ...b, rows: b.rows.filter((r) => !!acts[r.opens]) }))
    .filter((b) => b.rows.length > 0);
}

/**
 * How a page under the settings button (its home, a group, the circle chooser, the log report, Advanced) stands in the
 * frame, the same on both shells (Frits 2026-12-27, "parity, unless"): the tab bar shows, no tab is lit (Settings is on
 * none), and the settings button is not shown on the screen it opens.
 */
export const SETTINGS_PAGE_CHROME = Object.freeze({ tabBar: true, activeTab: null, gear: false });

/**
 * Where the settings home's back goes: the tab the person opened the settings button on, named by that tab's own word
 * ("← Contacten"). A place that is no tab (or none) goes to Vandaag, the home. Both shells read it; neither says "Mij".
 * @param {string|null} fromTab   the tab showing when the settings button was tapped
 * @param {object} manifest
 * @returns {{tab: string, labelKey: string}}
 */
export function settingsBackFor(fromTab, manifest) {
  const tabs = Array.isArray(manifest?.tabs) ? manifest.tabs : [];
  const tab = tabs.find((x) => x?.id === fromTab) ?? tabs.find((x) => x?.id === 'screens') ?? tabs[0] ?? null;
  return { tab: tab?.id ?? 'screens', labelKey: tab?.labelKey ?? 'circle.tab.vandaag' };
}

/** One group, by id, or null. */
export function settingsGroupFor(manifest, groupId) {
  return settingsHomeFor(manifest).groups.find((g) => g.id === groupId) ?? null;
}

/** Every section id declared under the gear: the old My data page paints none of these. */
export function settingsSectionIds(manifest) {
  return new Set(settingsHomeFor(manifest).groups.flatMap((g) => g.sections.map((s) => s.id)));
}

/**
 * The settings group an action from the persona panel or Vandaag opens: a device row, an agent row and a device offer
 * ("open my data") all land on Apparaten, where devices, agents and adding a device live. Null for an action no group answers.
 * @param {{kind?: string}|null} action
 * @returns {string|null}
 */
export function settingsGroupForAction(action) {
  // a screen's connect code, scanned on Me (`scanRoute.js` → screenPairing): Apparaten, where a screen is connected
  return action?.kind === 'open-my-data' || action?.kind === 'open-mydata' || action?.kind === 'connect-screen' ? 'devices' : null;
}
