/**
 * The person's drivers in three sections — Offerings · Interests · Goals — one projection both shells paint, and the
 * arguments every add / edit / remove sends through the waist (`agents:setProfileDriver`, `removeProfileDriver`), so
 * no shell derives a key or a kind.
 *
 * A driver is a profile property (`{kind, text, tags}`); release per circle is the profile's disclosure, by key, as
 * for every property. Offerings are keyed by their phrase (as before); a goal by its phrase under `goal:` so the same
 * words as an offering never overwrite it; interests are ONE driver (`interests`) whose tags carry the meaning.
 * Other driver kinds (hobby, desire, motivation, …) show in Goals, so nothing that still matches is hidden; an add there
 * is a goal.
 */
import { MATCH_MODES, defaultMatchMode } from '@onderling/agent-registry';
import { offeringKeyFor } from './offeringKey.js';
import { setMatchMode } from './matchSteering.js';
/** Interests are ONE driver under this key; its tags carry the meaning. */
export const INTERESTS_DRIVER_KEY = 'interests';

export const DRIVER_SECTION_IDS = Object.freeze(['offerings', 'interests', 'goals']);

const SECTIONS = Object.freeze({
  offerings: { kind: 'offering', labelKey: 'circle.mij.offerings_label' },
  interests: { kind: 'interest', labelKey: 'circle.mij.interests_label' },
  goals:     { kind: 'goal',     labelKey: 'circle.mij.goals_label' },
});

const norm = (tag) => String(tag ?? '').trim().toLowerCase();
const tagsOf = (tags) => (Array.isArray(tags) ? tags : String(tags ?? '').split(',')).map(norm).filter(Boolean);

/**
 * @param {Array<{key: string, kind: string, text?: string, tags?: string[]}>} drivers  the persona's driver rows
 * @returns {Array<{id: string, labelKey: string, kind: string, rows?: object[], key?: string, tags?: string[]}>}
 */
export function driverSections(drivers = []) {
  const list = Array.isArray(drivers) ? drivers : [];
  const interests = list.find((d) => d?.kind === 'interest' && d.key === INTERESTS_DRIVER_KEY);
  return DRIVER_SECTION_IDS.map((id) => {
    const { kind, labelKey } = SECTIONS[id];
    if (id === 'interests') return { id, kind, labelKey, key: INTERESTS_DRIVER_KEY, tags: [...(interests?.tags ?? [])] };
    if (id === 'goals') {
      // the person's other personal drivers (hobby, desire, motivation, …) are shown and removable here too — never
      // hidden while they still match; what is ADDED here is a goal
      return { id, kind, labelKey, rows: list.filter((d) => d && d.kind !== 'offering' && d.kind !== 'interest') };
    }
    return { id, kind, labelKey, rows: list.filter((d) => d?.kind === kind) };
  });
}

/**
 * The `setProfileDriver` arguments (without the persona id) for an add or an edit in a section; null when there is
 * nothing to write. Interests write their whole tag list (see `interestTagsAfter`).
 * @param {'offerings'|'interests'|'goals'} section
 * @param {{text?: string, tags?: string|string[], labels?: string[], categoryId?: string|null}} input
 *   `labels` = the proposed labels the person tapped on (`labelChips`), written with the typed tags, none twice;
 *   `categoryId` = the proposal's category, kept on an offering only
 */
export function driverWriteArgs(section, { text = '', tags = '', labels = [], categoryId = null } = {}) {
  const spec = SECTIONS[section];
  if (!spec) return null;
  if (section === 'interests') {
    const list = tagsOf(tags);
    return { key: INTERESTS_DRIVER_KEY, kind: 'interest', text: '', tags: list.join(',') };
  }
  const phrase = String(text ?? '').trim();
  const accepted = Array.isArray(labels) ? labels.map(norm).filter(Boolean) : [];
  // with no accepted label the typed tags go as typed (as before); with some, one list, none twice
  const tagText = accepted.length
    ? [...new Set([...tagsOf(tags), ...accepted])].join(',')
    : (Array.isArray(tags) ? tags.join(',') : String(tags ?? '').trim());
  if (!phrase && !tagText) return null;
  const base = offeringKeyFor({ text: phrase, tags: tagText });
  const category = section === 'offerings' && typeof categoryId === 'string' && categoryId ? { categoryId } : {};
  return { key: section === 'goals' ? `goal:${base}` : base, kind: spec.kind, text: phrase, tags: tagText, ...category };
}

/** The interest tags after one add or one remove (normalised; an existing tag is not doubled). */
export function interestTagsAfter(current = [], { add = null, remove = null } = {}) {
  let tags = tagsOf(current);
  if (remove != null) tags = tags.filter((x) => x !== norm(remove));
  if (add != null && norm(add) && !tags.includes(norm(add))) tags = [...tags, norm(add)];
  return tags;
}

/**
 * Save an add or an edit through the waist. Interests with no tags left are REMOVED (an empty driver is not one).
 * @returns {Promise<{ok: boolean, reason?: string}>}
 */
export async function saveDriver({ callSkill, personaId = 'default', section, input = {}, matchTargets = [] } = {}) {
  const args = driverWriteArgs(section, input);
  if (!args) return { ok: false, reason: 'empty' };
  if (section === 'interests' && !args.tags) return removeDriver({ callSkill, personaId, key: args.key });
  let res;
  try { res = (await callSkill('agents', 'setProfileDriver', { id: personaId, ...args })) ?? { ok: false }; }
  catch (e) { return { ok: false, reason: e?.message ?? 'failed' }; }
  // the add form's "use for matching", when the person tapped one: the existing choice per driver per circle, written
  // for each circle they are in now (`matchChoiceTargets`). Untouched, nothing is written: the usual value holds as
  // "not chosen", as it does in a circle joined later.
  // A circle whose write is refused is named back (`matchUnwritten`), so the shell can say it (`matchUnwrittenNote`).
  if (res?.ok === true && MATCH_MODES.includes(input?.matchMode)) {
    const unwritten = [];
    for (const tg of Array.isArray(matchTargets) ? matchTargets : []) {
      if (!tg?.circleId || !tg?.personaId) continue;
      const w = await setMatchMode({ callSkill, personaId: tg.personaId, circleId: tg.circleId, key: args.key, mode: input.matchMode });
      if (w?.ok !== true) unwritten.push(tg.circleId);
    }
    if (unwritten.length) return { ...res, matchUnwritten: unwritten };
  }
  return res;
}

/**
 * The line both shells show when the add form's matching choice could not be written in some circle: the circles by
 * name, under the section that saved. Null when there is nothing to say.
 * @param {object} model  the Me view model (`buildMijViewModel`)
 * @param {string} section  the section that saved
 * @param {{matchUnwritten?: string[]}|null} result  what `saveDriver` returned
 * @returns {{section: string, text: string}|null}
 */
export function matchUnwrittenNote(model, section, result, t) {
  const ids = Array.isArray(result?.matchUnwritten) ? result.matchUnwritten : [];
  if (!ids.length || typeof t !== 'function') return null;
  const nameOf = (id) => (Array.isArray(model?.circles) ? model.circles : []).find((c) => c?.circleId === id)?.name || id;
  return { section, text: t('circle.mij.add_matching_unwritten', { circles: ids.map(nameOf).join(', ') }) };
}

/**
 * "Use for matching" as the add form of a driver asks it: the three values with the kind's usual one pre-selected.
 * `picked` is what the person tapped (null: nothing yet); a tap is a choice, also of the usual value. Interests are ONE
 * driver: asked when it is new, not when a tag is added to it (its line per circle is in the Circles section then).
 * @param {{id: string, kind: string, tags?: string[]}} ds  a section from `driverSections`
 * @param {string|null} [picked]
 * @returns {{modes: readonly string[], preset: string, mode: string, chosen: boolean}|null}  null: the form does not ask
 */
export function addFormMatchChoice(ds, picked = null) {
  if (!ds || !SECTIONS[ds.id]) return null;
  if (ds.id === 'interests' && (ds.tags?.length ?? 0) > 0) return null;
  const preset = defaultMatchMode(ds.kind);
  const chosen = MATCH_MODES.includes(picked);
  return { modes: MATCH_MODES, preset, mode: chosen ? picked : preset, chosen };
}

/**
 * The circles the person is in now, each with the self that is in it (whose disclosure holds the choice there), off the
 * Me view model (`buildMijViewModel`). What the add form's choice is written for.
 * @returns {Array<{circleId: string, personaId: string}>}
 */
export function matchChoiceTargets(model) {
  return (Array.isArray(model?.circles) ? model.circles : [])
    .filter((c) => c?.circleId && c?.matchingPersonaId)
    .map((c) => ({ circleId: c.circleId, personaId: c.matchingPersonaId }));
}

/** Take a driver off the persona, by key, through the waist. */
export async function removeDriver({ callSkill, personaId = 'default', key } = {}) {
  if (typeof key !== 'string' || !key) return { ok: false, reason: 'key-required' };
  try { return (await callSkill('agents', 'removeProfileDriver', { id: personaId, key })) ?? { ok: false }; }
  catch (e) { return { ok: false, reason: e?.message ?? 'failed' }; }
}
