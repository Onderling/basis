/**
 * Today's "Customise this page" window, painted from the shared model (`customiseModel` in src/v2/vandaag.js) into the
 * kit's window (paintWindow, web/v2/uiParts.js): the title and ✕ are the window's; this paints its body and foot.
 * Every control reports an act (`onAct(act, args)`); the host turns it into the screen op it is (`customiseOp`) and
 * repaints. Nothing here changes the book itself. Mobile twin: VandaagCustomiseModal.js.
 *
 * As drawn (plans' neutral-look sketch, section 6): the pages first, as the same tabs as on Today, "+ New page" last;
 * the page's name with Rename, and on a page of one's own its circles; then one line per block (its name, two small
 * arrows, and a mark that opens its choices under it, one block open at a time); then what may be added. The foot holds
 * Undo and Remove page. A list of circles opens in the window's place, with a way back.
 *
 * What is open, and which list is showing, is the window's own paint state (`ui`), kept by the host between paints:
 * `{ open: blockId|null, list: null|{ kind: 'page' }|{ kind: 'block', blockId, control }, renaming: boolean,
 * openAfter: number|null }`: `openAfter` is the page's block count when Add was pressed; the block that comes after it
 * is the one just added, and it opens.
 */
import { translatorOr } from '../../src/locales/translatorOr.js';
import { sectionsOf } from '../../src/v2/screenSections.js';
import { circlesWords } from '../../src/v2/vandaag.js';
import { sectionLabel, openRow, shortChoice } from './uiParts.js';

export const CUSTOMISE_UI_START = Object.freeze({ open: null, list: null, renaming: false, openAfter: null });

/**
 * @param {HTMLElement} body                     the window's body
 * @param {object} a
 * @param {HTMLElement} [a.foot]                 the window's foot (Undo, Remove page)
 * @param {object} a.model                       customiseModel(book, { circles })
 * @param {(key: string, p?: object) => string} a.t
 * @param {(act: string, args: object) => void} a.onAct
 * @param {object} [a.ui]                        the window's paint state (CUSTOMISE_UI_START to begin)
 * @param {(ui: object) => void} [a.onUi]        a new paint state: the host keeps it and paints again
 * @returns {HTMLElement}
 */
export function renderVandaagCustomise(body, { foot = null, model, t, onAct, ui = CUSTOMISE_UI_START, onUi } = {}) {
  const tr = translatorOr(t, 'vandaagCustomise.js');
  const doc = body.ownerDocument ?? document;
  body.innerHTML = '';
  body.classList.add('vandaag-customise');
  if (foot) foot.innerHTML = '';
  if (!model) return body;
  const setUi = (patch) => onUi?.({ ...ui, ...patch });
  const btn = (label, cls, onClick, extra = {}) => {
    const b = doc.createElement('button');
    b.type = 'button';
    b.className = `cc-btn ${cls}`;
    b.textContent = label;
    if (extra.act) b.dataset.act = extra.act;
    if (extra.aria) b.setAttribute('aria-label', extra.aria);
    if (extra.disabled) b.disabled = true;
    b.addEventListener('click', onClick);
    return b;
  };
  const words = (label, sub) => {
    const w = doc.createElement('span');
    w.className = 'cc-row__words';
    const l = doc.createElement('span');
    l.className = 'cc-row__label';
    l.textContent = label;
    w.appendChild(l);
    if (sub != null) {
      const s = doc.createElement('span');
      s.className = 'cc-row__sub';
      s.textContent = sub;
      w.appendChild(s);
    }
    return w;
  };
  const line = (cls = '') => {
    const d = doc.createElement('div');
    d.className = `vandaag-customise__line${cls ? ` ${cls}` : ''}`;
    return d;
  };
  const pageName = (p) => p.name || tr('circle.screens.untitled');
  // the block just added is open; otherwise the one the person opened
  const openId = ui.openAfter != null && model.blocks.length > ui.openAfter ? model.blocks.at(-1).blockId : ui.open;

  // a list of circles in the window's place: the page's (ticks), a block's (ticks), or a block's one circle (a pick);
  // a list whose block or page has gone (an undo, another device) is not shown
  const block = ui.list?.kind === 'block' ? model.blocks.find((b) => b.blockId === ui.list.blockId) : null;
  const control = block?.controls.find((c) => c.kind === ui.list.control) ?? null;
  const src = ui.list?.kind === 'page' ? model.pageCircles : control;
  if (ui.list && src) {
    const back = btn(`‹ ${tr('circle.vandaag.pick_back')}`, 'cc-btn--ghost', () => setUi({ list: null }), { act: 'back' });
    body.appendChild(back);
    body.appendChild(sectionLabel(tr(ui.list.kind === 'page' ? 'circle.vandaag.page_circles' : control.titleKey), { doc }));
    const report = (value) => (ui.list.kind === 'page'
      ? onAct?.('page-circles', { pageId: model.pageId, value })
      : onAct?.('config', { pageId: model.pageId, blockId: block.blockId, index: block.index, kind: control.kind, value }));
    if (ui.list.kind === 'page' || control.form === 'circles') {
      // ticks: none ticked = all; "All circles" clears the ticks
      const picked = new Set(src.value ?? []);
      const tick = (label, checked, onChange, value) => {
        const lab = doc.createElement('label');
        lab.className = 'vandaag-customise__tick';
        const cb = doc.createElement('input');
        cb.type = 'checkbox';   // sets: op:screen-set-block-config or op:screen-set-circles — on your Today
        cb.checked = checked;
        if (value != null) cb.value = value;
        cb.addEventListener('change', () => onChange(cb.checked));
        lab.append(cb, doc.createTextNode(label));
        body.appendChild(lab);
      };
      tick(tr('circle.vandaag.circles_all'), picked.size === 0, () => report([]));
      for (const o of src.options) {
        tick(o.label, picked.has(o.value), (on) => {
          if (on) picked.add(o.value); else picked.delete(o.value);
          report([...picked]);
        }, o.value);
      }
    } else {
      // one circle: a tap picks it and goes back
      for (const o of src.options) {
        const row = openRow({ label: o.label ?? tr(o.labelKey, o.params), sub: o.value === src.value ? tr('circle.vandaag.chosen') : null,
          onOpen: () => { report(o.value); setUi({ list: null }); } }, { doc });
        row.dataset.value = String(o.value);
        body.appendChild(row);
      }
    }
    return body;
  }

  const PAINT = {
    'customise-page': (sec) => {
      // the pages as tabs, the same as on Today; "+ New page" last
      const tabs = doc.createElement('div');
      tabs.className = 'vandaag-customise__tabs';
      tabs.setAttribute('role', 'tablist');
      for (const p of model.pages) {
        const b = btn(pageName(p), `cc-btn--quiet${p.active ? ' is-active' : ''}`, () => {
          if (!p.active) { setUi({ open: null, renaming: false, openAfter: null }); onAct?.('switch-page', { pageId: p.id }); }
        }, { act: 'switch-page' });
        b.setAttribute('role', 'tab');
        b.setAttribute('aria-selected', String(p.active));
        b.dataset.pageId = p.id;
        tabs.appendChild(b);
      }
      tabs.appendChild(btn(tr('circle.vandaag.new_page_tab'), 'cc-btn--ghost', () => {
        setUi({ open: null, renaming: false, openAfter: null });
        onAct?.('add-page', { name: tr('circle.vandaag.new_page_name') });
      }, { act: 'add-page' }));
      sec.appendChild(tabs);
      // the page's name, with Rename: the line becomes a field and Save
      const nameLine = line();
      if (ui.renaming) {
        const input = doc.createElement('input');
        input.type = 'text';
        input.className = 'vandaag-customise__name';
        input.value = model.pageName;
        input.dataset.role = 'page-name';
        input.setAttribute('aria-label', tr('circle.vandaag.page_name'));
        const save = () => { setUi({ renaming: false }); onAct?.('rename-page', { pageId: model.pageId, name: input.value }); };
        input.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
        nameLine.append(input, btn(tr('circle.vandaag.page_name_save'), 'cc-btn--quiet', save, { act: 'rename-page' }));
      } else {
        nameLine.append(words(tr('circle.vandaag.page_name'), pageName({ name: model.pageName })),
          btn(tr('circle.vandaag.rename_page'), 'cc-btn--ghost', () => setUi({ renaming: true }), { act: 'rename' }));
      }
      sec.appendChild(nameLine);
      // a page of one's own: which circles it shows
      if (model.pageCircles) {
        sec.appendChild(openRow({ label: tr('circle.vandaag.page_circles'), sub: circlesWords(model.pageCircles.value, model.pageCircles.options, tr),
          onOpen: () => setUi({ list: { kind: 'page' } }), testId: 'customise-page-circles' }, { doc }));
      }
    },
    'customise-blocks': (sec) => {
      sec.appendChild(sectionLabel(tr('circle.vandaag.blocks_title'), { doc }));
      for (const b of model.blocks) {
        const open = openId === b.blockId;
        const name = tr(b.labelKey);
        const base = { pageId: model.pageId, blockId: b.blockId, index: b.index };
        const row = line(open ? 'is-open' : '');
        row.dataset.blockId = b.blockId;
        row.appendChild(words(name, null));
        row.appendChild(btn('↑', 'cc-btn--ghost vandaag-customise__arrow', () => onAct?.('up', base), { act: 'up', aria: tr('circle.vandaag.up'), disabled: !b.canUp }));
        row.appendChild(btn('↓', 'cc-btn--ghost vandaag-customise__arrow', () => onAct?.('down', base), { act: 'down', aria: tr('circle.vandaag.down'), disabled: !b.canDown }));
        const toggle = btn(open ? '⌃' : '⌄', 'cc-btn--ghost vandaag-customise__arrow', () => setUi({ open: open ? null : b.blockId, openAfter: null }),
          { act: 'open', aria: tr('circle.vandaag.block_open', { name }) });
        toggle.setAttribute('aria-expanded', String(open));
        row.appendChild(toggle);
        sec.appendChild(row);
        if (!open) continue;
        // the block's own choices, under it
        const choices = doc.createElement('div');
        choices.className = 'vandaag-customise__choices';
        choices.dataset.blockId = b.blockId;
        for (const c of b.controls) {
          const title = tr(c.titleKey);
          if (c.form === 'pick') {
            const head = doc.createElement('div');
            head.className = 'vandaag-customise__control-title';
            head.textContent = title;
            choices.appendChild(head);
            const options = c.options.map((o) => ({ value: o.value, label: o.label ?? tr(o.labelKey, o.params) }));
            const pick = shortChoice({ options, value: c.value, label: title, onPick: (value) => onAct?.('config', { ...base, kind: c.kind, value }) }, { doc });
            pick.dataset.control = c.kind;
            choices.appendChild(pick);
          } else if (c.form === 'text') {
            // labels, typed: "work, home": applied when the field is left or Enter is pressed
            const head = doc.createElement('label');
            head.className = 'vandaag-customise__control-title';
            head.textContent = title;
            choices.appendChild(head);
            const input = doc.createElement('input');
            input.type = 'text';
            input.dataset.control = c.kind;
            input.value = c.value;
            input.placeholder = tr('circle.vandaag.labels_placeholder');
            input.setAttribute('aria-label', title);
            input.addEventListener('change', () => { if (input.value !== c.value) onAct?.('config', { ...base, kind: c.kind, value: input.value }); });
            choices.appendChild(input);
          } else {
            // 'circles' (ticks) or 'list' (one): a row that opens the list in the window's place
            const chosen = c.options.find((o) => o.value === c.value);
            const sub = c.form === 'circles' ? circlesWords(c.value, c.options, tr)
              : (chosen ? (chosen.label ?? tr(chosen.labelKey, chosen.params)) : tr(c.pickKey ?? 'circle.vandaag.circle_pick'));
            const r = openRow({ label: title, sub, onOpen: () => setUi({ list: { kind: 'block', blockId: b.blockId, control: c.kind } }) }, { doc });
            r.dataset.control = c.kind;
            choices.appendChild(r);
          }
        }
        choices.appendChild(btn(tr('circle.vandaag.remove_from_page'), 'cc-btn--ghost is-danger', () => { setUi({ open: null, openAfter: null }); onAct?.('remove', base); }, { act: 'remove' }));
        sec.appendChild(choices);
      }
    },
    'customise-add': (sec) => {
      // what can be added: the block table's own for the person's pages, each with its sentence
      sec.appendChild(sectionLabel(tr('circle.vandaag.add_block_title'), { doc }));
      for (const a of model.addable) {
        const row = line();
        row.dataset.type = a.type;
        row.append(words(tr(a.labelKey), tr(a.descriptionKey)),
          btn(tr('circle.vandaag.add'), 'cc-btn--ghost', () => { setUi({ openAfter: model.blocks.length, list: null }); onAct?.('add', { pageId: model.pageId, type: a.type }); }, { act: 'add' }));
        sec.appendChild(row);
      }
    },
  };
  // the window's DECLARED sections (`screenSections.js`), in order, each by its id (= `data-section`)
  for (const d of sectionsOf('vandaagCustomise')) {
    const sec = doc.createElement('div');
    sec.dataset.section = d.id;
    PAINT[d.id]?.(sec);
    body.appendChild(sec);
  }
  // the foot: Undo (every change counts at once, so no Save), and Remove page, off while it is the only page
  if (foot) {
    const undo = btn(tr('circle.vandaag.undo'), 'cc-btn--ghost vandaag-customise__foot-left', () => onAct?.('undo', {}), { act: 'undo' });
    const removePage = btn(tr('circle.vandaag.remove_page'), 'cc-btn--danger', () => { setUi({ open: null, renaming: false }); onAct?.('remove-page', { pageId: model.pageId }); },
      { act: 'remove-page', disabled: !model.canRemovePage });
    foot.append(undo, removePage);
  }
  return body;
}
