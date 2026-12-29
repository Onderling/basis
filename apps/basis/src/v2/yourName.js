/**
 * "Your name": the ONE name field (the person's own editor, Today's name card). What a person types is what members
 * see, as typed: it is both the name on their card (`displayName`) and the name they use in circles (`handle`). There
 * is no uniqueness question: two people may share a name in a circle and are told apart by the avatar and a small
 * number (docs/decisions.md 2026-11-09); only a bot's name is its own, which the roster fold holds. A different name in
 * one circle (the join's optional mask) is that circle's own mark and is not touched here.
 *
 * Shared by both shells: they paint the field and call `saveYourName`; neither writes the two pinboard ops itself.
 */
import { isValidName } from '../core/wizards/joinGroupState.js';

/** The name the field shows: the card's name, else the name in circles, else nothing. */
export function yourNameOf(profile) {
  const shown = typeof profile?.displayName === 'string' ? profile.displayName.trim() : '';
  if (shown) return shown;
  const inCircles = typeof profile?.handle === 'string' ? profile.handle.trim() : '';
  return inCircles;
}

/**
 * The names the CURRENT bots of the person's circles go by (their roster rows proven `function`, the admitting admin's
 * word): a person may not take one, because a bot is addressed by its name in chat and the roster fold refuses a member
 * statement that names a bot's name. Read through the waist (`listMyCircles`, then each circle's `listGroupMembers`),
 * lower-cased; a circle whose roster cannot be read adds nothing.
 */
async function botNamesAcross(callSkill) {
  const names = new Set();
  let circles = [];
  try { circles = (await callSkill('pinboard', 'listMyCircles', {}))?.circles ?? []; } catch { circles = []; }
  for (const c of Array.isArray(circles) ? circles : []) {
    const groupId = typeof c === 'string' ? c : c?.id;
    if (typeof groupId !== 'string' || !groupId) continue;
    let rows = [];
    try { rows = (await callSkill('pinboard', 'listGroupMembers', { groupId }))?.members ?? []; } catch { rows = []; }
    for (const m of Array.isArray(rows) ? rows : []) {
      if (m?.provenKind === 'function' && typeof m.handle === 'string' && m.handle.trim()) names.add(m.handle.trim().toLowerCase());
    }
  }
  return names;
}

/**
 * Save what was typed as the person's name, both facts, as typed (trimmed at its ends only). A fact that already
 * holds the name is not written again.
 *
 * A name a current bot of one of the person's circles goes by is refused before anything is written (case-blind), with
 * its own words: saved, it would show here while members never see it. The name in circles (`handle`) is written
 * FIRST: when it fails nothing changed; when it went and the card's name did not, the answer says so ("partly saved"),
 * never the plain failure beside a name that did change.
 * @param {string} value  what was typed
 * @param {{ callSkill: (app: string, op: string, args?: object) => Promise<any>, profile?: object }} host
 *   `profile`: the loaded `getMyProfile` entry, to skip a write that changes nothing
 * @returns {Promise<{ ok: true, name: string } | { ok: false, error: string }>}  `error` is a locale key (the name card's
 *   words, said the same wherever the name is saved)
 */
export async function saveYourName(value, { callSkill, profile = null } = {}) {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!name) return { ok: false, error: 'circle.vandaag.onboarding_handle_empty' };
  if (!isValidName(name)) return { ok: false, error: 'circle.vandaag.onboarding_handle_unusable' };
  if (typeof callSkill !== 'function') return { ok: false, error: 'circle.vandaag.onboarding_handle_failed' };
  const write = async (op, args) => {
    const r = await Promise.resolve(callSkill('pinboard', op, args)).catch(() => null);
    return Boolean(r) && !r.error;
  };
  const handleChanges = profile?.handle !== name;
  if (handleChanges && (await botNamesAcross(callSkill)).has(name.toLowerCase())) {
    return { ok: false, error: 'circle.vandaag.onboarding_handle_bot' };
  }
  if (handleChanges && !(await write('setMyHandle', { handle: name }))) {
    return { ok: false, error: 'circle.vandaag.onboarding_handle_failed' };
  }
  if (profile?.displayName !== name && !(await write('setMyDisplayName', { displayName: name }))) {
    return { ok: false, error: handleChanges ? 'circle.vandaag.onboarding_handle_partly' : 'circle.vandaag.onboarding_handle_failed' };
  }
  return { ok: true, name };
}
