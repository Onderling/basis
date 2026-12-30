/**
 * A circle policy change in WORDS: a feature on or off, an axis set to an option, who decides an action now, what the
 * conversation contains now (the settings and governance screens' own labels, as locale keys), the rest counted.
 * Pure: the settings screen's proposal line, a decision card and "Nieuw voor jou"'s setting row read it.
 */
import { SETTINGS_ENUM_AXES, GOVERNANCE_CLASS_KEYS } from './circlePolicy.js';

/**
 * What a policy proposal changes, in words: a feature on or off, an axis set to an option (the settings screen's own
 * labels, as locale keys the shell translates in `params`), and the rest counted.
 * @param {object} patch   the proposal's subject (a `policyPatch`)
 * @returns {Array<{key: string, params: object}>}
 */
export function policyChangeLines(patch = {}) {
  const lines = [];
  let other = 0;
  for (const [k, v] of Object.entries(patch ?? {})) {
    if (k === 'features' && v && typeof v === 'object') {
      for (const [f, on] of Object.entries(v)) lines.push({ key: on ? 'circle.settings.change_on' : 'circle.settings.change_off', params: { whatKey: `circle.settings.feat.${f}` } });
    } else if (k === 'governance' && v && typeof v === 'object') {
      // who decides an action now (a proposal's patch holds only the actions that change, `policyPatch`)
      for (const [action, cls] of Object.entries(v)) {
        if (GOVERNANCE_CLASS_KEYS[cls]) lines.push({ key: 'circle.settings.change_who', params: { whatKey: `circle.governance.action.${action}`, toKey: `circle.governance.class.${GOVERNANCE_CLASS_KEYS[cls]}` } });
        else other += 1;
      }
    } else if (k === 'conversationKinds' && Array.isArray(v)) {
      // what the conversation contains now: the whole list (it is one field, not a map)
      const toKeys = v.filter((kind) => typeof kind === 'string' && kind).map((kind) => `circle.conversationKinds.${kind}`);
      lines.push({ key: 'circle.settings.change_set', params: { whatKey: 'circle.settings.conversationKinds', toKeys: toKeys.length ? toKeys : ['circle.settings.kinds_none'] } });
    } else if (SETTINGS_ENUM_AXES.includes(k) && typeof v === 'string') {
      lines.push({ key: 'circle.settings.change_set', params: { whatKey: `circle.settings.${k}`, toKey: `circle.settings.opt.${v}` } });
    } else other += 1;
  }
  if (other) lines.push({ key: 'circle.settings.change_other', params: { n: other } });
  return lines;
}

/** The change lines as one sentence in the viewer's words (`t` the shell's translator). */
export function policyChangeText(lines = [], t = (k) => k) {
  return lines.map((l) => t(l.key, {
    ...l.params,
    ...(l.params?.whatKey ? { what: t(l.params.whatKey) } : {}),
    ...(l.params?.toKey ? { to: t(l.params.toKey) } : {}),
    ...(Array.isArray(l.params?.toKeys) ? { to: l.params.toKeys.map((k) => t(k)).join(', ') } : {}),
  })).join(', ');
}

/**
 * The patch between two whole policies (two consecutive `policy-update` versions): each feature that flipped, each
 * other axis whose value differs. What `policyChangeLines` puts in words.
 * @param {object} prev
 * @param {object} next
 * @returns {object}
 */
export function policyPatchBetween(prev = {}, next = {}) {
  const patch = {};
  const keys = new Set([...Object.keys(prev ?? {}), ...Object.keys(next ?? {})]);
  for (const k of keys) {
    const a = prev?.[k];
    const b = next?.[k];
    if (k === 'features' && (a || b)) {
      const fs = new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})]);
      const changed = Object.fromEntries([...fs].filter((f) => Boolean(a?.[f]) !== Boolean(b?.[f])).map((f) => [f, Boolean(b?.[f])]));
      if (Object.keys(changed).length) patch.features = changed;
    } else if (k === 'governance' && (a || b)) {
      // per action, as a proposal's patch: only the actions whose class changed
      const acts = new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})]);
      const changed = Object.fromEntries([...acts].filter((x) => a?.[x] !== b?.[x]).map((x) => [x, b?.[x]]));
      if (Object.keys(changed).length) patch.governance = changed;
    } else if (JSON.stringify(a) !== JSON.stringify(b)) patch[k] = b;
  }
  return patch;
}

/**
 * Did the circle's policy move between what an OPEN circle was drawn from and what this device now holds? Its tabs,
 * gates and "+" menu are read from the policy when it opens, so a change that arrives while it is open (an admin's
 * save, a vote decided, the first policy of a joined circle) is drawn again by both shells when this says so.
 * @param {object|null} drawnFrom  the policy the open circle was drawn from
 * @param {object|null} now        the policy this device holds now
 * @returns {boolean}
 */
export function policyMoved(drawnFrom, now) {
  if (!now || typeof now !== 'object') return false;
  return Object.keys(policyPatchBetween(drawnFrom ?? {}, now)).length > 0;
}
