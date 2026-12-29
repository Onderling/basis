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
 * Save what was typed as the person's name, both facts, as typed (trimmed at its ends only). A fact that already
 * holds the name is not written again.
 *
 * A name a current bot of one of the person's circles goes by is refused by `setMyHandle` (the one rule, case-blind), with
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
  if (handleChanges) {
    // setMyHandle refuses a name a current bot of one of the person's circles goes by (the one rule, in pinboard)
    let r = null;
    try { r = await callSkill('pinboard', 'setMyHandle', { handle: name }); } catch { r = null; }
    if (r?.bot) return { ok: false, error: 'circle.vandaag.onboarding_handle_bot' };
    if (!r || r.error) return { ok: false, error: 'circle.vandaag.onboarding_handle_failed' };
  }
  if (profile?.displayName !== name && !(await write('setMyDisplayName', { displayName: name }))) {
    return { ok: false, error: handleChanges ? 'circle.vandaag.onboarding_handle_partly' : 'circle.vandaag.onboarding_handle_failed' };
  }
  return { ok: true, name };
}
