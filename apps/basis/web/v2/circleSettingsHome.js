/**
 * basis v2 — the person's settings (web DOM renderer), behind the settings button (the gear beside the persona button,
 * on every tab): the home paints the declared bands, each under its label (This app · This device and your account ·
 * Help, and Developer only with the switch on), each row a door; the chooser lists the person's circles, each opening
 * that circle's settings screen. What is listed, in which band and order, is the manifest's (`settingsHomeBands`); this
 * only paints, with the shared parts (a section label, a row that opens). "Find a setting" stands at the top: while
 * something is typed its results (the shared `settingsSearch`) stand in place of the bands.
 */
import { versionLine } from '../../src/v2/versionLine.js';
import { settingsHomeBands } from '../../src/v2/settingsHome.js';
import { settingsSearch } from '../../src/v2/settingsSearch.js';
import { settingsSearchField } from './settingsSearchField.js';
import { basisManifest } from '../../src/index.js';
import { translatorOr } from '../../src/locales/translatorOr.js';
import { sectionLabel, openRow } from './uiParts.js';

// each row's hook for the host and the specs, by what it opens: a group's screen, the chooser, the developer tool, a door
const ROW_CLASS = {
  group: (r) => `cc-settings__group cc-settings__group--${r.id}`,
  'per-circle': () => 'cc-settings__per-circle',
  advanced: () => 'cc-settings__advanced',
  door: (r) => `cc-settings__door-row cc-settings__door-row--${r.id}`,
};

export function renderSettingsHome(container, { t, onBack, backLabel = null, onOpenGroup, onOpenPerCircle, onOpenDoor, onAdvanced, version } = {}) {
  if (!container) return container;
  const tr = translatorOr(t, 'circleSettingsHome.js');
  // its back names the tab the settings button was tapped on (`settingsBackFor`): "← Contacten"
  page(container, tr, tr('circle.settings_home.title'), onBack, backLabel);
  const list = document.createElement('div');
  list.className = 'cc-settings__list';
  // what each kind of row does here; a row whose act the host did not give is not painted (Advanced: the developer switch)
  const act = {
    group: typeof onOpenGroup === 'function' ? (r) => onOpenGroup(r.id) : null,
    'per-circle': typeof onOpenPerCircle === 'function' ? () => onOpenPerCircle() : null,
    advanced: typeof onAdvanced === 'function' ? () => onAdvanced() : null,
    door: typeof onOpenDoor === 'function' ? (r) => onOpenDoor({ id: r.id, labelKey: r.labelKey, target: r.target }) : null,
  };
  // "Find a setting": what the home shows, searched; a section's result opens its group's screen at that row
  const search = settingsSearchField({
    tr,
    search: (q) => settingsSearch(basisManifest, q, { t: tr, acts: act }),
    onChoose: (r) => (r.sectionId ? onOpenGroup(r.groupId, { focus: r.sectionId }) : act[r.opens](r.row)),
    onIdle: (idle) => { list.hidden = !idle; },
  });
  container.append(search.field, search.results);
  for (const band of settingsHomeBands(basisManifest, act)) {
    const label = sectionLabel(tr(band.labelKey));
    label.classList.add('cc-settings__band');
    label.dataset.band = band.id;
    list.appendChild(label);
    for (const r of band.rows) list.appendChild(door(tr(r.labelKey), ROW_CLASS[r.opens](r), () => act[r.opens](r), r.id));
  }
  container.appendChild(list);
  // the build this tab runs (the tag the publish baked in; '' on a dev server): "which version are you on" has an answer
  // at the foot of the settings (2026-09-19: a laptop on last week's build looked like a laptop that receives nothing)
  if (typeof version === 'string') {
    const v = document.createElement('p');
    v.className = 'cc-settings__fact cc-settings__version';
    v.textContent = versionLine(version, tr);
    container.appendChild(v);
  }
  return container;
}

/** The person's circles, each a door to that circle's own settings (never a copy of them). */
export function renderCircleSettingsChooser(container, { t, circles = [], onBack, onOpenCircle } = {}) {
  if (!container) return container;
  const tr = translatorOr(t, 'circleSettingsHome.js');
  page(container, tr, tr('circle.settings_home.per_circle'), onBack, tr('circle.settings_home.back'));
  const list = document.createElement('div');
  list.className = 'cc-settings__list';
  if (!circles.length) {
    const none = document.createElement('p');
    none.className = 'cc-settings__fact';
    none.textContent = tr('circle.settings_home.no_circles');
    list.appendChild(none);
  }
  for (const c of circles) list.appendChild(door(c.name || c.id, 'cc-settings__circle', () => onOpenCircle?.(c.id), c.id));
  container.appendChild(list);
  return container;
}

function page(container, tr, titleText, onBack, backLabel) {
  container.innerHTML = '';
  container.className = 'cc-mydata cc-settings';
  const header = document.createElement('div');
  header.className = 'cc-mydata__header';
  if (typeof onBack === 'function') {
    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'cc-mydata__back';
    back.textContent = backLabel ?? tr('circle.settings_home.back');
    back.addEventListener('click', () => onBack());
    header.appendChild(back);
  }
  const h = document.createElement('h2');
  h.className = 'cc-mydata__title';
  h.textContent = titleText;
  header.appendChild(h);
  container.appendChild(header);
}

/** A row that opens something: the shared part (its words, then "›"), with this screen's hook classes and id. */
function door(text, cls, onClick, id) {
  const b = openRow({ label: text, onOpen: onClick });
  b.className = `${b.className} cc-settings__row ${cls}`;
  b.dataset.id = id;
  return b;
}
