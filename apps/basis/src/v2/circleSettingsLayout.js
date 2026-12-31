/**
 * A CIRCLE'S SETTINGS PAGE, ITS ORDER, DECLARED ONCE: which group each section stands in, in which order, and which
 * groups sit behind the one closed "Advanced". Both shells paint this list and nothing else decides an order (before,
 * each shell ordered its sections by hand from ADVANCED_SETTINGS, and the two had drifted).
 *
 * A section id is a section name (`features`, `own`, `apps`, `consensus`, `recipeApply`, `appSettings`,
 * `capabilities`, `pairedDevices`, `storageNote`), `axis:<policy axis>` (SETTINGS_ENUM_AXES) or `control:<id>` (a
 * control of the `settings` op). In view: what this circle has, then the person's own part. Behind "Advanced", four
 * groups: how the circle decides, where its data lives, its apps, and this device (which applies in every circle).
 * The save, the proposal answer and the "pending" note are not sections: each shell keeps them where it has them,
 * the "pending" note in view.
 */

export const CIRCLE_SETTINGS_LAYOUT = Object.freeze([
  Object.freeze({ id: 'has', labelKey: 'circle.settings.group.has', sections: Object.freeze(['features', 'control:private-dm']) }),
  // the person's own part carries its own heading (circleOwnSettings.js CIRCLE_OWN_HEADING_KEY)
  Object.freeze({ id: 'mine', labelKey: null, sections: Object.freeze(['own']) }),
  Object.freeze({
    id: 'advanced', labelKey: 'circle.settings.advanced', folded: true,
    groups: Object.freeze([
      Object.freeze({ id: 'decides', labelKey: 'circle.settings.group.decides', sections: Object.freeze([
        'consensus', 'axis:decisionDeadline', 'axis:governanceEnactment', 'axis:agents', 'axis:revealPolicy', 'axis:llmTool',
        'axis:view', 'control:conversation-kinds', 'control:notices',
      ]) }),
      Object.freeze({ id: 'data', labelKey: 'circle.settings.group.data', sections: Object.freeze([
        'axis:pod', 'storageNote', 'axis:storagePosture', 'axis:sharePosture', 'recipeApply', 'pairedDevices',
      ]) }),
      Object.freeze({ id: 'apps', labelKey: 'circle.settings.group.apps', sections: Object.freeze(['apps', 'appSettings', 'capabilities']) }),
      Object.freeze({ id: 'device', labelKey: 'circle.settings.group.device', lineKey: 'circle.settings.group.device_line',
        sections: Object.freeze(['control:transport-mode', 'control:relay-endpoint', 'control:wake-nudges']) }),
    ]),
  }),
]);

/** Every group in page order, the in-view ones and those inside "Advanced", each with whether it is folded. */
export function settingsGroups(layout = CIRCLE_SETTINGS_LAYOUT) {
  const out = [];
  for (const g of layout) {
    if (Array.isArray(g.groups)) for (const sub of g.groups) out.push({ ...sub, folded: g.folded === true });
    else out.push({ ...g, folded: g.folded === true });
  }
  return out;
}

/** Every section id in page order. */
export function settingsSectionOrder(layout = CIRCLE_SETTINGS_LAYOUT) {
  return settingsGroups(layout).flatMap((g) => g.sections);
}

/** The group a section stands in (`{id, labelKey, folded, …}`), or null for an id the page does not place. */
export function settingsSectionGroup(id, layout = CIRCLE_SETTINGS_LAYOUT) {
  return settingsGroups(layout).find((g) => g.sections.includes(id)) ?? null;
}

/** Does this section sit behind the closed "Advanced"? */
export function isFoldedSection(id, layout = CIRCLE_SETTINGS_LAYOUT) {
  return settingsSectionGroup(id, layout)?.folded === true;
}

/**
 * The page as a shell paints it: the in-view groups, then "Advanced" with its groups. `has(id)` says whether the shell
 * has something to paint for a section here (a control the manifest does not declare, paired devices without a
 * household): a group with nothing to paint is left out, and so is "Advanced" when every group in it is.
 * @returns {Array<{id: string, labelKey: string|null, lineKey?: string, folded: boolean, sections: string[], groups?: object[]}>}
 */
export function circleSettingsPage(has = () => true, layout = CIRCLE_SETTINGS_LAYOUT) {
  const keep = (g) => ({ ...g, sections: g.sections.filter((id) => has(id)) });
  const out = [];
  for (const g of layout) {
    if (Array.isArray(g.groups)) {
      const groups = g.groups.map(keep).filter((sub) => sub.sections.length);
      if (groups.length) out.push({ id: g.id, labelKey: g.labelKey, folded: g.folded === true, sections: [], groups });
    } else {
      const k = keep(g);
      if (k.sections.length) out.push({ ...k, folded: g.folded === true });
    }
  }
  return out;
}
