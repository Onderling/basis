/**
 * recoveryFile — state helpers for the two recovery-file doors, shared by the web wizard and
 * the RN modal. Zero DOM, zero RN: value transforms + async submits over callSkill.
 *
 * Export: `household.exportRecoveryFile` → the sealed file text (the registry, sealed to the owner's
 * key — the phrase is the only secret). Import: `household.importRecoveryFile({file})` → the circles
 * that came back. Saving and picking the file is the platform layer's job.
 */
import { localFileStamp } from '../../v2/localFileStamp.js';

export function initialExportState() {
  return {
    submitting: false, submitError: null, file: null, filename: null, circles: 0,
    // Per circle, the person's choice: carry the circle's MEMBER LIST so a new device can find the
    // circle again (Frits, 2026-09-13 — default on). Loaded by `loadExportChoices`; `null` until then.
    choices: null,
    // What the made file carries, per circle: how many OTHER members the list names, or null when it
    // carries nothing (un-ticked, or nobody but the owner).
    rosters: null,
  };
}

/**
 * The circles the file would carry, each with the roster choice ON — the export door lists them with a
 * checkbox before the person makes the file.
 */
export async function loadExportChoices({ state, callSkill }) {
  try {
    const r = await callSkill('household', 'listRecoveryCircles', {});
    state.choices = (Array.isArray(r?.circles) ? r.circles : []).map((c) => ({ id: c.id, name: c.name ?? null, roster: true }));
  } catch { state.choices = []; }
  return state;
}

/** Flip one circle's roster choice. */
export function toggleRosterChoice(state, circleId) {
  for (const c of state.choices ?? []) if (c.id === circleId) c.roster = !c.roster;
  return state;
}

/** The circles whose roster the file carries, as the export op takes them — or undefined for "all" when no choice was loaded. */
export function tickedRosterCircles(state) {
  if (!Array.isArray(state?.choices)) return undefined;
  return state.choices.filter((c) => c.roster).map((c) => c.id);
}

export function initialImportState() {
  return { fileText: '', filename: null, submitting: false, submitError: null, result: null };
}

/**
 * `basis-recovery-2026-09-04T16-30-00.json` — the app's name (Basis), then a word a person recognises in a folder, by their own clock and in
 * their own language (`circle.wizard.recovery.file_name`: "recovery" in English, "herstel" in Dutch). The translated
 * word is kept to letters, digits and dashes, so it is a file name on every phone.
 */
export function recoveryFilename(now = new Date(), { t = null } = {}) {
  let word = null;
  try { word = typeof t === 'function' ? t('circle.wizard.recovery.file_name') : null; } catch { word = null; }
  const safe = typeof word === 'string' && word !== 'circle.wizard.recovery.file_name'
    ? word.toLowerCase().normalize('NFKD').replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') : '';
  return `basis-${safe || 'recovery'}-${localFileStamp(now)}.json`;
}

export const canImport = (state) => typeof state?.fileText === 'string' && state.fileText.trim().length > 0 && !state.submitting;

/** The translation key for an import refusal code (the shells render `t(key)`). */
export function importErrorKey(code) {
  if (code === 'not-your-file') return 'circle.wizard.recovery.err_not_yours';
  if (code === 'unreadable-file') return 'circle.wizard.recovery.err_unreadable';
  if (code === 'no-recovery-seal') return 'circle.wizard.recovery.err_needs_phrase';
  return 'circle.wizard.recovery.err_failed';
}

/** The translation key for an export refusal code: a device without the recovery seal is told how to get it. */
export function exportErrorKey(code) {
  if (code === 'no-recovery-seal') return 'circle.wizard.recovery.err_needs_phrase';
  return 'circle.wizard.recovery.err_failed';
}

export async function submitExport({ state, callSkill, t = null }) {
  state.submitting = true; state.submitError = null;
  try {
    const rosters = tickedRosterCircles(state);
    const r = await callSkill('household', 'exportRecoveryFile', rosters ? { rosters } : {});
    if (!r?.ok || typeof r.file !== 'string') throw new Error(r?.error ?? 'export-failed');
    state.file = r.file; state.circles = r.circles ?? 0; state.filename = recoveryFilename(new Date(), { t });
    state.rosters = r.rosters ?? null;
  } catch (err) { state.submitError = err?.message ?? String(err); }
  state.submitting = false;
  return state;
}

export async function submitImport({ state, callSkill }) {
  state.submitting = true; state.submitError = null;
  try {
    const r = await callSkill('household', 'importRecoveryFile', { file: state.fileText });
    if (!r?.ok) throw Object.assign(new Error(r?.error ?? 'import-failed'), { code: r?.error });
    // `bootstrap`: the file carried rosters — the agent runs the same consume the add-a-device offer
    // uses (announce to every member, pull every lane), so the circles talk to this device again
    // without a relaunch.
    state.result = { agents: r.agents ?? 0, circles: Array.isArray(r.circles) ? r.circles : [], bootstrap: r.bootstrap ?? null };
  } catch (err) { state.submitError = err?.code ?? err?.message ?? String(err); }
  state.submitting = false;
  return state;
}
