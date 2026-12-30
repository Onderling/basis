/**
 * The "+ Add" windows of the two lists, Circles and Contacts: what each window holds, read from the one declaration
 * (`manifest.addWindows`), and how the Contacts window's paste field decides. Both shells paint the window from this
 * (web: web/v2/addWindow.js, the phone: screens/v2/AddWindow.js) with the shared window part; neither lists a row of
 * its own.
 *
 * A window has a title, an optional field (the Contacts one: a sentence above it, an optional Scan, the field, one
 * primary button that stays grey until something is in the field) and rows that open something, each with a quiet
 * line saying what it does. A row's target is a nav item (`{kind:'nav', to}` for a view no op backs, or an op); the
 * shell runs it as it runs the "+"'s buttons.
 */
import { routeScan, scanSayKey } from './scanRoute.js';

const windowsOf = (manifest) => (Array.isArray(manifest?.addWindows) ? manifest.addWindows : []);

/**
 * The declared window for one list, or null when the manifest declares none for it.
 * @param {object} manifest
 * @param {'circles'|'contacts'} id
 * @returns {{ id: string, buttonKey: string, titleKey: string,
 *   field: { for: string, leadKey: string, scanKey: string|null, hintKey: string, submitKey: string }|null,
 *   rows: Array<{ id: string, labelKey: string, subKey: string|null, target: object }> }|null}
 */
export function addWindowFor(manifest, id) {
  const w = windowsOf(manifest).find((x) => x?.id === id);
  if (!w) return null;
  const f = w.field ?? null;
  return {
    id: w.id,
    buttonKey: w.buttonKey,
    titleKey: w.titleKey,
    field: f ? { for: f.for, leadKey: f.leadKey, scanKey: f.scanKey ?? null, hintKey: f.hintKey, submitKey: f.submitKey } : null,
    rows: (w.rows ?? []).map((r) => ({ id: r.id, labelKey: r.labelKey, subKey: r.subKey ?? null, target: r.target })),
  };
}

/** Whether the field's primary button is live: something other than spaces is in the field. */
export function addFieldReady(text) {
  return String(text ?? '').trim().length > 0;
}

/**
 * What the field's primary button does with the text: nothing for an empty field; the words to say (and the text
 * stays) for a code that is unreadable or not for this field; else the routed result the shell hands on.
 * @param {string} text
 * @param {string} purpose  the field's `for` (the scan router's purpose)
 * @returns {{ kind: 'empty' } | { kind: 'say', sayKey: string } | { kind: 'route', text: string, route: object }}
 */
export function addFieldVerdict(text, purpose) {
  const input = String(text ?? '').trim();
  if (!input) return { kind: 'empty' };
  const route = routeScan(input, { for: purpose });
  const sayKey = scanSayKey(route);
  if (sayKey) return { kind: 'say', sayKey };
  return { kind: 'route', text: input, route };
}
