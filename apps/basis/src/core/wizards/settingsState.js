/**
 * settings — state helpers lifted from
 * src/web/wizards/settingsWizard.js (2026-05-24).
 *
 * Settings is a panel of mostly-independent controls (locale +
 * transport-mode + pinboard handle/displayName/holiday-mode) — there
 * isn't much step-machine here, but the LOAD + SAVE substrate
 * calls + the language/transport option catalogues ARE portable.
 *
 * Mobile parity: RN's settings screen reuses these helpers so the
 * substrate-call patterns + UX taxonomies stay in lockstep.
 */

/** Language options exposed in the General section. */
export const LANG_OPTIONS = Object.freeze([
  { code: 'en', name: 'English'     },
  { code: 'nl', name: 'Nederlands'  },
]);

/** Transport-mode options exposed in the General section. */
export { TRANSPORT_MODES } from '../../v2/circleSettingsControls.js';   // the one list of transport modes

/** Initial panel state — both reads start as null (loading). */
export function initialState() {
  return {
    profile:    null,    // {handle, displayName, ...} from pinboard
    holiday:    null,    // boolean or null
    loading:    true,
    loadError:  null,
  };
}

/**
 * Load profile + holiday-mode in sequence, swallowing per-skill
 * errors (so a missing holiday-mode skill doesn't block the
 * profile section).  Mutates state in place; returns the mutated
 * state.
 */
export async function loadSettings({ state, callSkill }) {
  try {
    const p = await callSkill('pinboard', 'getPinboardProfile', {});
    state.profile = p ?? null;
  } catch { /* swallow */ }
  try {
    const h = await callSkill('pinboard', 'getHolidayMode', {});
    state.holiday = h?.holidayMode === true;
  } catch { /* swallow */ }
  state.loading = false;
  return state;
}

// The person's NAME is not saved here: "Your name" is one field, saved by the shared `saveYourName` (src/v2/yourName.js),
// which both shells' wizards call.

/** Toggle holiday mode.  Returns {ok, holidayMode} or {ok:false, error}. */
export async function setHolidayMode({ callSkill, on }) {
  try {
    const r = await callSkill('pinboard', 'setHolidayMode', { on: !!on });
    return { ok: true, holidayMode: r?.holidayMode ?? !!on };
  } catch (err) {
    return { ok: false, error: err?.message ?? String(err) };
  }
}
