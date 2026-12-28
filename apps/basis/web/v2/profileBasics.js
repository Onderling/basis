/**
 * basis v2 — the person's own basics (web DOM renderer): "Your name" (one field: what is typed is what members see, as
 * typed; the shared `yourName.js` saves it), and the coarse location. Painted at
 * the top of the person's own editor (`openAboutMePanel`), where Mij's "Edit" door leads, with how coarsely a circle
 * may see the place (`coarsenessLine` over the shared view model's `general.place`); Mij itself is the declared
 * screen (name, readings, devices) and lists no section by hand. Pure render — the host loads `getMyProfile` and
 * dispatches the pinboard mutations behind the callbacks (`onSaveName(name)` → the shared `saveYourName`).
 */
import { translatorOr } from '../../src/locales/translatorOr.js';
import { fieldAfterLoad } from '../../src/v2/fieldAfterLoad.js';
import { yourNameOf } from '../../src/v2/yourName.js';
import { coarsenessLine } from '../../src/v2/personaView.js';

export function renderProfileBasics(container, {
  profile = {},
  place = null,       // the general persona's place row of the shared view model (`buildMijViewModel().general.place`)
  geocodeResult = null,
  busy = false,
  nameError = null,   // a locale key: why the last name save did not go (the shared saveYourName's answer)
  t,
  onSaveName,
  onGeocode,
  onSaveLocation,
  onClearLocation,
} = {}) {
  if (!container) return container;
  const tr = translatorOr(t, 'profileBasics.js');
  // A repaint keeps what the person typed: the editor paints at once and again when the profile arrives, and replacing
  // an edited field with the stored value wiped a name typed in between (Save then saw no change and sent nothing).
  // It keeps the field ITSELF too, focus included: a new element swapped in mid-typing lost every keystroke after the
  // swap to the old, detached one.
  const prevField = (cls) => container.querySelector(`.${cls}`);
  const prevName = prevField('cc-profile__name');
  const focused = prevName && prevName === prevName.ownerDocument?.activeElement ? prevName : null;
  container.innerHTML = '';
  container.className = 'cc-profile';

  // ── your name: ONE field, its own Save beside it (the only fact here saved by a button) ──
  const idSection = section(tr('circle.profile.your_name'));
  const nameInput = keptInput(yourNameOf(profile), 'cc-profile__name', prevName);
  nameInput.setAttribute('aria-label', tr('circle.profile.your_name'));
  const nameLine = document.createElement('div');
  nameLine.className = 'cc-profile__line';
  nameLine.appendChild(nameInput);
  // Save is the window's one primary act; Search is quiet, "Use this" on a found place its primary, Clear a text button
  nameLine.appendChild(button(tr('circle.profile.save'), 'cc-profile__save', () => {
    if (typeof onSaveName === 'function') onSaveName(nameInput.value);
  }, 'primary'));
  idSection.appendChild(nameLine);
  const nameHint = document.createElement('p');
  nameHint.className = nameError ? 'cc-profile__hint cc-profile__hint--error' : 'cc-profile__hint';
  nameHint.textContent = tr(nameError ?? 'circle.profile.your_name_hint');
  idSection.appendChild(nameHint);
  container.appendChild(idSection);
  if (focused) focused.focus();

  // ── location ──────────────────────────────────────────────────────────────
  const locSection = section(tr('circle.profile.location'));
  const current = document.createElement('p');
  current.className = 'cc-profile__loc-current';
  current.textContent = profile.location?.label
    ? tr('circle.profile.loc_current', { label: profile.location.label })
    : tr('circle.profile.loc_none');
  locSection.appendChild(current);
  // how coarsely a circle may see the place, in words: the place has no row of its own under "About you" to say it
  const coarse = coarsenessLine(place?.ladder, tr);
  if (coarse) {
    const line = document.createElement('p');
    line.className = 'cc-profile__hint cc-profile__loc-coarseness';
    line.textContent = coarse;
    locSection.appendChild(line);
  }
  const geoRow = document.createElement('div');
  geoRow.className = 'cc-profile__geo';
  const geoInput = document.createElement('input');
  geoInput.type = 'text';
  geoInput.className = 'cc-profile__geo-input';
  geoInput.placeholder = tr('circle.profile.geo_placeholder');
  geoRow.appendChild(geoInput);
  geoRow.appendChild(button(tr('circle.profile.geo_search'), 'cc-profile__geo-search', () => {
    const q = geoInput.value.trim();
    if (q && typeof onGeocode === 'function') onGeocode(q);
  }));
  locSection.appendChild(geoRow);
  if (geocodeResult?.label) {
    const res = document.createElement('div');
    res.className = 'cc-profile__geo-result';
    const lbl = document.createElement('span');
    lbl.textContent = geocodeResult.label;
    res.appendChild(lbl);
    res.appendChild(button(tr('circle.profile.geo_use'), 'cc-profile__geo-use', () => { if (typeof onSaveLocation === 'function') onSaveLocation(); }, 'primary'));
    locSection.appendChild(res);
  }
  if (profile.location?.label) {
    locSection.appendChild(button(tr('circle.profile.loc_clear'), 'cc-profile__loc-clear', () => { if (typeof onClearLocation === 'function') onClearLocation(); }, 'ghost'));
  }
  // WHO sees the location is a disclosure on the persona layer — in this same editor, below
  const locHint = document.createElement('p');
  locHint.className = 'cc-profile__loc-disclosure-hint';
  locHint.textContent = tr('circle.profile.loc_disclosure_hint');
  locSection.appendChild(locHint);
  container.appendChild(locSection);


  if (busy) {
    const b = document.createElement('div');
    b.className = 'cc-profile__busy';
    b.textContent = tr('circle.profile.saving');
    container.appendChild(b);
  }
  return container;

  // ── helpers ──
  function section(titleText) {
    const s = document.createElement('section');
    s.className = 'cc-profile__section';
    const h = document.createElement('h3');
    h.className = 'cc-profile__section-title';
    h.textContent = titleText;
    s.appendChild(h);
    return s;
  }
  // the field, kept across a repaint (see above): what the person typed stays, a field still showing the last loaded
  // value takes the new one
  function keptInput(value, cls, prev = null) {
    const input = prev ?? document.createElement('input');
    input.type = 'text';
    input.className = cls;
    const kept = fieldAfterLoad({ current: prev?.value ?? null, drawn: prev?.dataset?.drawn ?? null, loaded: value });
    input.dataset.drawn = value;   // what was painted: a value that differs from it is the person's own typing
    if (input.value !== kept) input.value = kept;
    return input;
  }
  function button(text, cls, onClick, kind = 'quiet') {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `cc-btn cc-btn--${kind} ${cls}`;
    b.textContent = text;
    b.addEventListener('click', onClick);
    return b;
  }
}
