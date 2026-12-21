/**
 * attachEntries — what the composer's "+" offers HERE.
 *
 * Three places were answering this and each had its own version: the web host filtered the projected
 * menu, the mobile composer filtered it again, and the journey that checks the answer reimplemented
 * the filter to have something to check. Three readings of one question is how the menu came to render
 * nothing on one shell and something on another.
 *
 * The answer is a composition of things that already exist:
 *   · `renderAttachments(manifest)` — the projected entries, per app, from `surfaces.attach`;
 *   · `opAvailability` — is this op composed here (apps only — the DEVICE is not an app the circle
 *     composes), is its feature on, may this member do it;
 *   · and the shell's own honesty check: an entry whose dispatch path is not wired is not painted.
 *     Frits, 2026-09-01: *"We should never offer functions that actually don't work."*
 *
 * Pure. The shells paint what this returns and dispatch `{appOrigin, opId}` through the waist.
 */
import { renderAttachments } from '@onderling/app-manifest';
import { featureHasSurface } from './circleTabs.js';

/**
 * @param {object} a
 * @param {Record<string, object>} a.manifestsByOrigin  `{appOrigin → manifest}` — every composed app,
 *   plus basis. An app that declares no `surfaces.attach` simply contributes nothing.
 * @param {{of: (opId: string) => {state: string}}|null} [a.availability]  the circle's three-rung answer
 * @param {boolean} [a.mediaWired]  does this circle have a sealed-media composition? The FILE entry
 *   (`via: 'media'`) never reaches the waist — it rides the media pipeline — so the catalogue has no
 *   say over it and this is the only question that decides whether it can work.
 * @param {'circle'|'own'} [a.scope]  WHERE the "+" is: a circle's composer (default) or the person's own (Vandaag) —
 *   only entries declared for it (`surfaces.attach.scopes`, default circle). An `own` entry is offered only when its
 *   add lands in the own store with no circle named: a noun's generic add (the own route answers a DECLARED atom only,
 *   and the projection requires `add` to be declared) or an op that says `own`.
 * @returns {Array<{opId:string, appOrigin:string, label:string, params?:Array, itemType?:string, group?:string, via?:string, scopes:string[], fields?:Array}>}
 */
export function attachEntriesFor({ manifestsByOrigin = {}, availability = null, mediaWired = false, scope = 'circle' } = {}) {
  const out = [];
  for (const [appOrigin, manifest] of Object.entries(manifestsByOrigin ?? {})) {
    if (!manifest || !Array.isArray(manifest.operations)) continue;
    for (const entry of renderAttachments(manifest).attachMenu) {
      // never offer what doesn't work: an op that needs a feature with no surface (making a list, with nothing that
      // shows lists) is left out of the "+"
      const op = manifest.operations.find((o) => o?.id === entry.opId);
      if ((op?.requires ?? []).some((f) => !featureHasSurface(f))) continue;
      // The dispatch address, carried: an op id alone is not one, since two apps may declare the same
      // id. The shells used to know it only because the menu came from a single manifest.
      out.push({ ...entry, appOrigin });
    }
  }
  return out
    .filter((e) => (Array.isArray(e.scopes) ? e.scopes : ['circle']).includes(scope))
    .filter((e) => (e.via === 'media' ? mediaWired : true))
    // an admin act waits until the roster says this viewer is one: greyed here would still tap, into a refusal
    .filter((e) => {
      if (!availability) return true;
      const st = availability.of(e.opId);
      return st.state !== 'hidden' && !(st.state === 'greyed' && st.reason === 'role');
    });
}

export default attachEntriesFor;

/**
 * The "+" entry that makes an item of this type HERE — what a tab's own add button runs, so "＋ Add task" on the Tasks
 * tab opens the same form as "+ → Task" in the composer. A walk (2026-11-05) found the tab's button doing nothing on
 * both phones: mobile put "/addtask " into a composer the Tasks tab does not show, web asked through `prompt()`.
 * `null` when this circle offers no such entry (the button is then not painted: never offer what does not work).
 *
 * @param {Array<{itemType?: string}>} entries  `attachEntriesFor`'s answer for this circle
 * @param {string} itemType
 * @returns {object|null}
 */
export function attachEntryForType(entries, itemType) {
  return (Array.isArray(entries) ? entries : []).find((e) => e?.itemType === itemType) ?? null;
}

/**
 * The op a "+" entry's FORM paints: the entry's form, not the op's raw params. A walk on the phone found "＋ Add task"
 * opening a form titled "tasks:addTask" that listed every param by its programme name, with the model's hint as its
 * intro. Where the entry declares `fields` (`surfaces.attach.fields`), the form asks exactly those, each with its
 * `labelKey`; its title is the entry's own label; the chat hint (written for the model) is left out. An entry that
 * declares no fields keeps the op's params, so nothing is silently dropped.
 *
 * @param {{opId: string, label?: string, fields?: Array<{name: string, labelKey?: string}>, params?: Array}} entry
 * @param {{id: string, params?: Array, surfaces?: object}|null} declared  the op as its manifest declares it
 * @param {(key: string) => string} t
 * @returns {object} an op for the shells' form (web `openPagePanel`, mobile `OpPageModal`)
 */
export function attachFormOp(entry, declared, t) {
  const base = declared ?? { id: entry.opId, params: entry.params ?? [] };
  const all = Array.isArray(base.params) ? base.params : [];
  const fields = Array.isArray(entry.fields) && entry.fields.length ? entry.fields : null;
  const params = fields
    ? fields.map((f) => {
      const p = all.find((x) => x?.name === f.name);
      return p ? { ...p, ...(f.labelKey ? { labelKey: f.labelKey } : {}) } : null;
    }).filter(Boolean)
    : all;
  const { chat: _modelHint, ...surfaces } = base.surfaces ?? {};
  return {
    ...base,
    params,
    surfaces: { ...surfaces, page: { kind: 'side-panel', title: entry.label ? t(entry.label) : entry.opId } },
  };
}

/**
 * The args a "+" entry dispatches with: what its form asked, and the args its preset fixes (`surfaces.attach.presets`:
 * the noticeboard's ask · offer · lend are one op with the intent fixed). The fixed args win: the entry IS that act.
 * Both shells' form submit and no-input tap go through this, so no door drops the intent.
 *
 * @param {{args?: object}} entry  an `attachEntriesFor` entry
 * @param {object} [asked]          what the form (or nothing) gave
 * @returns {object}
 */
export function attachEntryArgs(entry, asked = {}) {
  const fixed = entry?.args && typeof entry.args === 'object' ? entry.args : {};
  return { ...(asked ?? {}), ...fixed };
}

/** True when an entry fixes args of its own (a preset: the board's ask · offer · lend). */
const fixesArgs = (entry) => !!(entry?.args && typeof entry.args === 'object' && Object.keys(entry.args).length);

/**
 * The one key a "+" entry has. The op alone is not one: a preset makes several entries of one op ("Ask for something",
 * "Offer something" and "Lend something out" are all postRequest). Both shells key and name their menu items by it.
 */
export function attachEntryKey(entry) {
  const base = `${entry?.appOrigin ?? ''}:${entry?.opId ?? ''}`;
  return fixesArgs(entry) ? `${base}:${entry.label ?? JSON.stringify(entry.args)}` : base;
}

/**
 * May this entry be pinned to the person's "+" sheet? A bookmark is an address and never an op's args (plusPins.js),
 * so an entry that fixes args is not offered: bookmarked, it would open as its op's plain form, not as what was pinned.
 */
export function attachEntryPinnable(entry) {
  return !!entry?.opId && !fixesArgs(entry);
}
