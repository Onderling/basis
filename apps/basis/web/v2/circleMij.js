/**
 * basis v2 — "Name and personas", the person's own editor (web DOM renderer), as ordinary cards: each part under a
 * section label (the shared part), in a card of rows (PERSONA_CARD_LOOK, src/v2/uiParts.js, read as `--persona-*`).
 *
 * Five cards over the shared read-model (`src/v2/personaView.js` → buildMijViewModel; web ≡ mobile by construction), in
 * the order the shared declaration gives (`PERSONA_EDITOR_CARDS`, src/v2/personaEditorCards.js):
 *   1. About you, in general — the default profile's facts as rows (what it is · its value); a row opens its own
 *      editor, which says in words how coarsely a circle may see it,
 *   2. Interests — the interest tags as chips, 3. What you offer and look for — the offerings and goals as chips,
 *   4. Your personas — one card per profile; per fact: follows the general one / its own value / not shared,
 *   5. What each circle sees — per circle: persona × fact × how coarse × what it shows, with the share acts.
 *
 * Pure render — the host (`circleApp.js`) owns the op calls:
 *   onSetProperty(key, value)                        → setProfileProperty (default profile)
 *   onSaveDriver(section, {text, tags, labels, categoryId, matchMode?})     → the shared saveDriver (setProfileDriver / removeProfileDriver);
 *                                                    matchMode only when the person tapped one in the form
 *   onRemoveDriver(key)                                 → the shared removeDriver (removeProfileDriver)
 *   onCreatePersona(name, { takeOfferings })         → createProfile (newPersonaArgs)
 *   onToggleDisclosure(circleId, key, on, personaId) → setProfileDisclosure
 *   onSetMatchMode(circleId, key, mode, personaId)     → the shared setMatchMode ("use for matching": off · quiet · notify)
 *   onSetMayAsk(circleId, key, on, personaId)         → the shared setMayAsk ("people may ask me" about a shown offering)
 *   onShareToCircle(circleId, personaId)             → push the release to the roster
 */

import { interestTagsAfter, addFormMatchChoice } from '../../src/v2/driversSection.js';
import { MATCH_MODES } from '@onderling/agent-registry';   // off · quiet · notify, in the order the control shows them
import { labelChips, toggleLabel } from '../../src/v2/labelProposal.js';   // the chips under the text: proposed labels, off until tapped
import { translatorOr } from '../../src/locales/translatorOr.js';
import { sentUnaskedLine } from '../../src/v2/sentUnaskedRow.js';
import { shareOutcome, mediaRefusedHere } from '../../src/v2/shareOutcome.js';
import { personaPanelState, coarsenessLine } from '../../src/v2/personaView.js';
import { sectionLabel } from './uiParts.js';
import { PERSONA_EDITOR_CARDS, driverSectionsOfCard } from '../../src/v2/personaEditorCards.js';   // the five cards, in order

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

/** A card of the editor (PERSONA_EDITOR_CARDS): its section label (small grey capitals, the shared part), then its card. */
function section(tr, cardId) {
  const card = PERSONA_EDITOR_CARDS.find((c) => c.id === cardId);
  const sec = el('section', 'cc-mij__section');
  sec.dataset.card = cardId;
  sec.appendChild(sectionLabel(tr(card.labelKey)));
  return sec;
}

/**
 * The add form's "use for matching" (the shared `addFormMatchChoice`): three buttons, the usual one pre-pressed, a tap
 * kept in the form. Returns null when the form does not ask; else the node and `picked()` (null until tapped).
 */
function addFormMatching(tr, ds) {
  let picked = null;
  if (!addFormMatchChoice(ds)) return null;
  const box = el('div', 'cc-mij__matching cc-mij__add-matching');
  box.appendChild(el('div', 'cc-mij__matching-title', tr('circle.mij.add_matching_title')));
  const modes = el('span', 'cc-mij__matching-modes');
  modes.setAttribute('role', 'group');
  modes.setAttribute('aria-label', tr('circle.mij.add_matching_title'));
  const paint = () => {
    const choice = addFormMatchChoice(ds, picked);
    modes.replaceChildren();
    for (const mode of choice.modes) {
      const btn = el('button', `cc-mij__matching-mode${mode === choice.mode ? ' is-active' : ''}`, tr(`circle.mij.match_mode.${mode}`));
      btn.type = 'button';
      btn.dataset.mode = mode;
      btn.setAttribute('aria-pressed', String(mode === choice.mode));
      btn.addEventListener('click', () => { picked = mode; paint(); });
      modes.appendChild(btn);
    }
  };
  paint();
  box.append(modes, el('p', 'cc-mij__matching-note', tr('circle.mij.add_matching_note')));
  return { node: box, picked: () => (addFormMatchChoice(ds, picked).chosen ? picked : null) };
}

export function renderMij(container, {
  model,
  t,
  lang = 'nl',
  onSetProperty,
  onSaveDriver,
  onRemoveDriver,
  onCreatePersona,
  onSetPersonaProperty,
  onPersonaWrite,
  onToggleDisclosure,
  onSetMatchMode,
  onSetMayAsk,
  matchUnwritten = null,   // {section, text} | null — the add form's matching choice some circle refused (matchUnwrittenNote)
  stoppedLabels = [],      // the labels the person stopped matching on, on this device (matchDeclines)
  onResumeLabel,           // (label) → match on it again
  onShareToCircle,
  onSetPicture,
  resolvePicture,
  currentPicture = null,
  // Can this circle carry a picture (a seal strategy for its media)? Where it cannot, a picture disclosed to it says
  // so on its row — a share there leaves it out. Absent → no claim either way. (The add form never lists the picture:
  // it offers the charter's coarse keys only.)
  canCarryMedia = null,
} = {}) {
  if (!container) return container;
  const tr = translatorOr(t, 'circleMij.js');
  container.innerHTML = '';
  container.className = 'cc-mij';

  // no model yet = the first load still runs; a model that is not ok = the load failed (the shared decision)
  const state = personaPanelState(model);
  if (state.show !== 'panel') {
    container.appendChild(el('p', 'cc-mij__empty-note', tr(state.key)));
    return container;
  }

  // the five cards, in the order the shared declaration gives (PERSONA_EDITOR_CARDS)
  const paint = {
    general: () => renderGeneral(tr, model, { onSetProperty, onSetPicture, resolvePicture, currentPicture }),
    interests: () => renderDriverCard(tr, model, 'interests', { onSaveDriver, onRemoveDriver, lang, matchUnwritten }),
    offers: () => renderDriverCard(tr, model, 'offers', { onSaveDriver, onRemoveDriver, lang, matchUnwritten }),
    personas: () => renderPersonas(tr, model, { onCreatePersona, onSetPersonaProperty, onPersonaWrite }),
    circles: () => renderCircles(tr, model, { onToggleDisclosure, onSetMatchMode, onSetMayAsk, stoppedLabels, onResumeLabel, onShareToCircle, canCarryMedia }),
  };
  for (const card of PERSONA_EDITOR_CARDS) container.appendChild(paint[card.id]());
  return container;
}

// ── 1 · About you, in general ───────────────────────────────────────────────
function renderGeneral(tr, model, { onSetProperty, onSetPicture, resolvePicture, currentPicture }) {
  const sec = section(tr, 'general');
  const panel = el('div', 'cc-mij__panel');

  // Profile picture — a media-typed persona attribute. Pick an image → the host
  // seals + stores it (and re-seals it per circle on disclosure). The preview
  // resolves the sealed inline thumbnail via the injected resolver. Only shown
  // when the host wires the seam (a sealed-capable circle) — no unsealed upload.
  if (typeof onSetPicture === 'function') {
    const picRow = el('div', 'cc-mij__row cc-mij__row--picture');
    picRow.dataset.key = 'profilePicture';
    picRow.appendChild(el('span', 'cc-mij__key', tr('circle.mij.profilePicture')));
    const preview = document.createElement('img');
    preview.className = 'cc-mij__picture-preview';
    preview.alt = tr('circle.mij.profilePicture');
    if (currentPicture && typeof resolvePicture === 'function') {
      Promise.resolve(resolvePicture(currentPicture)).then((u) => { if (u) preview.src = u; }).catch(() => { /* keep empty */ });
    }
    picRow.appendChild(preview);
    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = 'image/*';
    fileInput.className = 'cc-mij__picture-input';
    fileInput.addEventListener('change', () => {
      const f = fileInput.files && fileInput.files[0];
      if (f) onSetPicture(f);
    });
    picRow.appendChild(fileInput);
    panel.appendChild(picRow);
  }

  for (const p of (model.general?.properties || [])) {
    const row = el('div', 'cc-mij__row');
    row.dataset.key = p.key;
    row.appendChild(el('span', 'cc-mij__key', tr(`circle.aboutme.key.${p.key}`, { defaultValue: p.key })));

    // A property may carry an `l10n` prefix (e.g. availability) so its value +
    // bucket OPTIONS localise; charter attributes have none and show raw values.
    const valLabel = (v) => (p.l10n && v != null ? tr(`${p.l10n}.${v}`, { defaultValue: v }) : v);

    // Value cell — a quiet button that flips open the inline editor beneath.
    const valueBtn = el('button', 'cc-mij__value-btn', valLabel(p.value) ?? tr('circle.mij.not_set'));
    valueBtn.type = 'button';
    if (p.value == null) valueBtn.classList.add('cc-mij__value-btn--unset');
    row.appendChild(valueBtn);

    if (typeof onSetProperty === 'function') {
      valueBtn.addEventListener('click', () => {
        const open = row.querySelector('.cc-mij__editor');
        if (open) { open.remove(); return; }
        const editor = el('div', 'cc-mij__editor');
        // the row's own page says how coarsely a circle may see this fact, in words (no ladder, no ∅)
        const coarse = coarsenessLine(p.ladder, tr);
        if (coarse) editor.appendChild(el('span', 'cc-mij__hint cc-mij__coarseness', coarse));
        if (p.free) {
          const input = el('input', 'cc-mij__input');
          input.type = 'text';
          input.value = p.value ?? '';
          input.placeholder = tr('circle.aboutme.place_placeholder');
          const save = el('button', 'cc-btn cc-btn--primary', tr('circle.aboutme.save'));
          save.type = 'button';
          save.addEventListener('click', () => onSetProperty(p.key, input.value.trim()));
          editor.append(input, save);
        } else {
          // A whenField property (availability) can carry an optional free-text "when" note
          // (the descriptor's finest 'detail' rung). Compose { state, when } when a when is
          // present; a bare state string otherwise — the store keeps it opaque either way.
          let whenDraft = p.when ?? '';
          const compose = (state) => (p.whenField && whenDraft.trim() ? { state, when: whenDraft.trim() } : state);
          for (const b of (p.buckets || [])) {
            const btn = el('button', 'cc-btn', valLabel(b));
            btn.type = 'button';
            if (b === p.value) btn.classList.add('is-active');
            btn.addEventListener('click', () => onSetProperty(p.key, compose(b)));
            editor.appendChild(btn);
          }
          if (p.whenField) {
            const whenInput = el('input', 'cc-mij__input');
            whenInput.type = 'text';
            whenInput.value = whenDraft;
            whenInput.placeholder = tr('circle.mij.availability_when_ph');
            whenInput.addEventListener('input', () => { whenDraft = whenInput.value; });
            const whenSave = el('button', 'cc-btn cc-btn--primary', tr('circle.aboutme.save'));
            whenSave.type = 'button';
            whenSave.addEventListener('click', () => onSetProperty(p.key, compose(p.value ?? p.buckets[0])));
            editor.append(whenInput, whenSave);
          }
        }
        row.appendChild(editor);
      });
    }
    panel.appendChild(row);
  }

  sec.appendChild(panel);
  return sec;
}

// ── 2 · Interests, 3 · What you offer and look for ──────────────────────────
// The drivers' sections a card holds (shared `driverSectionsOfCard`): Interests on their own; Offerings and Goals
// together. Each chip can be taken off again; release per circle is the last card, by key, like every property.
// `lang` is threaded in rather than closed over: this is a module-level function, not nested inside
// `renderMij`, so the `lang` it used to read resolved to NOTHING and the coarse-category chip threw a
// ReferenceError — taking the persona screen down for anyone whose offering carries a category.
function renderDriverCard(tr, model, cardId, { onSaveDriver, onRemoveDriver, lang = 'nl', matchUnwritten = null }) {
  const sec = section(tr, cardId);
  const panel = el('div', 'cc-mij__panel');
  const sections = driverSectionsOfCard(cardId, model.general?.drivers || []);
  for (const ds of sections) {
    const row = el('div', `cc-mij__row cc-mij__row--drivers cc-mij__row--${ds.id}`);
    row.dataset.section = ds.id;
    // a card of one section is named by its label already; a card of two names each
    if (sections.length > 1) row.appendChild(el('span', 'cc-mij__key', tr(ds.labelKey)));
    const chips = el('div', 'cc-mij__chips');
    const removeButton = (what, onClick) => {
      const x = el('button', 'cc-mij__chip-remove', '×');
      x.type = 'button';
      x.setAttribute('aria-label', tr('circle.mij.driver_remove', { what }));
      x.addEventListener('click', onClick);
      return x;
    };
    if (ds.id === 'interests') {
      for (const tg of ds.tags) {
        const chip = el('span', 'cc-mij__chip cc-mij__chip--tag');
        chip.appendChild(el('b', 'cc-mij__chip-text', tg));
        if (typeof onSaveDriver === 'function') {
          chip.appendChild(removeButton(tg, () => onSaveDriver('interests', { tags: interestTagsAfter(ds.tags, { remove: tg }) })));
        }
        chips.appendChild(chip);
      }
    } else {
      for (const d of ds.rows) {
        const chip = el('span', 'cc-mij__chip');
        chip.appendChild(el('b', 'cc-mij__chip-text', d.text || d.tags.join(', ')));
        for (const tg of d.tags) chip.appendChild(el('span', 'cc-mij__chip-tag', tg));
        // "≈ categorie" — the coarse rung this item coarsens to under disclosure (offerings: the taxonomy category)
        if (d.categoryId) {
          const coarse = (d.categoryLabel && (d.categoryLabel[lang] || d.categoryLabel.nl)) || d.categoryId;
          chip.appendChild(el('span', 'cc-mij__chip-badge', tr('circle.mij.approx', { category: coarse })));
        }
        if (typeof onRemoveDriver === 'function') chip.appendChild(removeButton(d.text || d.key, () => onRemoveDriver(d.key)));
        chips.appendChild(chip);
      }
    }
    row.appendChild(chips);
    // the add form's matching choice that some circle refused (the shared `matchUnwrittenNote`)
    if (matchUnwritten?.section === ds.id && matchUnwritten.text) row.appendChild(el('p', 'cc-mij__matching-note cc-mij__add-matching-unwritten', matchUnwritten.text));
    panel.appendChild(row);
    if (typeof onSaveDriver !== 'function') continue;

    if (ds.id === 'interests') {
      // one interest at a time: a tag, added to the one interests driver
      const form = el('div', 'cc-mij__form cc-mij__form--interests');
      const tag = el('input', 'cc-mij__input');
      tag.type = 'text';
      tag.placeholder = tr('circle.mij.interest_add_ph');
      const save = el('button', 'cc-btn cc-btn--primary', tr('circle.mij.offering_save'));
      save.type = 'button';
      const matching = addFormMatching(tr, ds);   // asked while the interests driver is new
      save.addEventListener('click', () => {
        const v = tag.value.trim();
        const matchMode = matching?.picked() ?? null;
        if (v) onSaveDriver('interests', { tags: interestTagsAfter(ds.tags, { add: v }), ...(matchMode ? { matchMode } : {}) });
      });
      form.append(tag, ...(matching ? [matching.node] : []), save);
      panel.appendChild(form);
      continue;
    }
    const add = el('button', `cc-mij__add cc-mij__add--${ds.id}`, tr(ds.id === 'goals' ? 'circle.mij.goal_add' : 'circle.mij.offering_add'));
    add.type = 'button';
    add.addEventListener('click', () => {
      const open = panel.querySelector(`.cc-mij__form--${ds.id}`);
      if (open) { open.remove(); return; }
      const form = el('div', `cc-mij__form cc-mij__form--${ds.id}`);
      const text = el('input', 'cc-mij__input');
      text.type = 'text';
      text.placeholder = tr(ds.id === 'goals' ? 'circle.mij.goal_text_ph' : 'circle.mij.offering_text_ph');
      const tags = el('input', 'cc-mij__input');
      tags.type = 'text';
      tags.placeholder = tr('circle.mij.offering_tags_ph');
      // the proposed labels as chips (the shared `labelChips`): off until tapped; what is switched on is saved
      let on = [];
      const proposed = () => labelChips({ text: text.value, kind: ds.kind, on });
      const labels = el('div', 'cc-mij__labels');
      const paintLabels = () => {
        const { chips, costKey } = proposed();
        labels.replaceChildren();
        if (chips.length) labels.appendChild(el('span', 'cc-mij__labels-title', tr('circle.labels.title')));
        for (const c of chips) {
          const chip = el('button', `cc-btn cc-btn--quiet cc-mij__label${c.on ? '' : ' cc-mij__label--off'}`, c.label);
          chip.type = 'button';
          chip.setAttribute('aria-pressed', String(c.on));
          chip.setAttribute('aria-label', tr(c.on ? 'circle.labels.chip_on' : 'circle.labels.chip_off', { label: c.label }));
          chip.addEventListener('click', () => { on = toggleLabel(on, c.label); paintLabels(); });
          labels.appendChild(chip);
        }
        if (costKey) labels.appendChild(el('span', 'cc-mij__labels-cost', tr(costKey)));
      };
      text.addEventListener('input', paintLabels);
      const matching = addFormMatching(tr, ds);
      const save = el('button', 'cc-btn cc-btn--primary', tr('circle.mij.offering_save'));
      save.type = 'button';
      save.addEventListener('click', () => {
        if (!text.value.trim() && !tags.value.trim()) return;   // nothing to match on
        const { labels: accepted, categoryId } = proposed();
        const matchMode = matching?.picked() ?? null;
        onSaveDriver(ds.id, { text: text.value.trim(), tags: tags.value.trim(), labels: accepted, categoryId, ...(matchMode ? { matchMode } : {}) });
      });
      const cancel = el('button', 'cc-btn cc-btn--ghost', tr('circle.mij.offering_cancel'));
      cancel.type = 'button';
      cancel.addEventListener('click', () => form.remove());
      form.append(text, tags, labels, ...(matching ? [matching.node] : []), save, cancel);
      add.after(form);
      text.focus();
    });
    panel.appendChild(add);
  }

  sec.appendChild(panel);
  return sec;
}

// ── 4 · Your personas ───────────────────────────────────────────────────────
function renderPersonas(tr, model, { onCreatePersona, onSetPersonaProperty, onPersonaWrite }) {
  const sec = section(tr, 'personas');
  const grid = el('div', 'cc-mij__grid');

  for (const p of (model.personas || [])) {
    const card = el('article', p.isDefault ? 'cc-mij__card cc-mij__card--root' : 'cc-mij__card');
    card.dataset.personaId = p.id;
    const head = el('div', 'cc-mij__card-head');
    head.appendChild(el('h4', 'cc-mij__card-name', p.name ?? tr(p.nameKey)));
    card.appendChild(head);

    for (const entry of (p.entries || [])) {
      const line = el('div', 'cc-mij__entry');
      line.dataset.key = entry.key;
      line.appendChild(el('span', 'cc-mij__entry-key', tr(`circle.aboutme.key.${entry.key}`, { defaultValue: entry.key })));
      if (entry.state === 'own') {
        // The general persona's own values are the general ones: no "own" mark there.
        if (!p.isDefault) line.appendChild(el('span', 'cc-mij__own-mark', tr('circle.mij.own_mark')));
        // Value-localised keys (availability) show their localised token, not a raw one.
        const ownDisp = (entry.l10n && entry.value != null)
          ? tr(`${entry.l10n}.${entry.value}`, { defaultValue: entry.value })
          : entry.value;
        line.appendChild(el('b', 'cc-mij__own-value', ownDisp ?? ''));
      } else if (entry.state === 'inherit') {
        line.appendChild(el('span', 'cc-mij__inherit', tr('circle.mij.follows_general')));
      } else {
        line.appendChild(el('span', 'cc-mij__absent', tr('circle.mij.absent')));
      }
      card.appendChild(line);
    }
    // who may write to this persona first (firstContact.js): each control's choices, the one in force marked; a tap
    // sets it on THIS persona
    for (const row of (p.firstContact || [])) {
      const box = el('div', 'cc-mij__first-contact');
      box.dataset.key = row.key;
      box.appendChild(el('span', 'cc-mij__entry-key', tr(row.labelKey)));
      for (const choice of row.choices) {
        const on = choice.value === row.value;
        const b = el('button', on ? 'cc-mij__choice cc-mij__choice--on' : 'cc-mij__choice', tr(choice.labelKey));
        b.type = 'button';
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        b.dataset.testid = `mij-first-contact-${p.id}-${row.key}-${String(choice.value)}`;
        if (typeof onSetPersonaProperty === 'function' && !on) b.addEventListener('click', () => onSetPersonaProperty(p.id, row.key, choice.value));
        else b.disabled = !on;
        box.appendChild(b);
      }
      card.appendChild(box);
    }
    // how far the person's own "+" goes for this persona (plusCeilingRow.js): its four choices, the one in force marked;
    // a tap writes what the row says (its own op), for THIS persona
    if (p.plusCeiling) {
      const row = p.plusCeiling;
      const box = el('div', 'cc-mij__first-contact cc-mij__plus-ceiling');
      box.dataset.key = row.key;
      box.appendChild(el('span', 'cc-mij__entry-key', tr(row.labelKey)));
      for (const choice of row.choices) {
        const on = choice.value === row.value;
        const b = el('button', on ? 'cc-mij__choice cc-mij__choice--on' : 'cc-mij__choice', tr(choice.labelKey));
        b.type = 'button';
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        b.dataset.testid = `mij-plus-ceiling-${p.id}-${choice.value}`;
        if (typeof onPersonaWrite === 'function' && !on) b.addEventListener('click', () => onPersonaWrite(row.write(choice.value)));
        else b.disabled = !on;
        box.appendChild(b);
      }
      box.appendChild(el('span', 'cc-mij__hint', tr(row.hintKey)));
      card.appendChild(box);
    }
    // what goes out without asking (sentUnaskedRow.js): one line per kind of value and per place, each taken off by a tap
    if (p.sentUnasked) {
      const row = p.sentUnasked;
      const box = el('div', 'cc-mij__first-contact cc-mij__sent-unasked');
      box.appendChild(el('span', 'cc-mij__entry-key', tr(row.labelKey)));
      for (const e of row.entries) {
        box.appendChild(el('span', 'cc-mij__hint', sentUnaskedLine(e, { t: tr })));
        const b = el('button', 'cc-mij__choice', tr(row.removeKey));
        b.type = 'button';
        b.dataset.testid = `mij-sent-unasked-${p.id}-${e.kind}`;
        if (typeof onPersonaWrite === 'function') b.addEventListener('click', () => onPersonaWrite(e.remove));
        else b.disabled = true;
        box.appendChild(b);
      }
      card.appendChild(box);
    }
    grid.appendChild(card);
  }

  // Dashed potential-action card: a new persona (createProfile).
  const add = el('button', 'cc-mij__add-card', tr('circle.mij.new_persona'));
  add.type = 'button';
  if (typeof onCreatePersona === 'function') {
    add.addEventListener('click', () => {
      const open = grid.querySelector('.cc-mij__form');
      if (open) { open.remove(); return; }
      const form = el('div', 'cc-mij__form cc-mij__card');
      const name = el('input', 'cc-mij__input');
      name.type = 'text';
      name.placeholder = tr('circle.mij.new_persona_ph');
      // what you offer — also as this persona? Unticked: a work persona must not silently 'offer' your gardening
      const offerRow = el('label', 'cc-mij__new-offerings');
      const offer = el('input', 'cc-mij__new-offerings-tick');
      offer.type = 'checkbox';   // sets: form:createProfile — the new persona takes your offerings
      offer.checked = false;
      const offerText = el('span', null, '');
      const wordOffer = () => { offerText.textContent = tr('circle.mij.new_persona_offerings', { name: name.value.trim() || tr('circle.mij.new_persona_offerings_unnamed') }); };
      wordOffer();
      name.addEventListener('input', wordOffer);
      offerRow.append(offer, offerText);
      const create = el('button', 'cc-btn cc-btn--primary', tr('circle.mij.new_persona_create'));
      create.type = 'button';
      create.addEventListener('click', () => { const v = name.value.trim(); if (v) onCreatePersona(v, { takeOfferings: offer.checked }); });
      const cancel = el('button', 'cc-btn cc-btn--ghost', tr('circle.mij.new_persona_cancel'));
      cancel.type = 'button';
      cancel.addEventListener('click', () => form.remove());
      form.append(name, offerRow, create, cancel);
      grid.appendChild(form);
      name.focus();
    });
  } else {
    add.disabled = true;
    add.title = tr('circle.mij.new_persona_unavailable');
  }
  grid.appendChild(add);

  sec.appendChild(grid);
  return sec;
}

// ── 5 · What each circle sees ───────────────────────────────────────────────
function renderCircles(tr, model, { onToggleDisclosure, onSetMatchMode = null, onSetMayAsk = null, stoppedLabels = [], onResumeLabel = null, onShareToCircle, canCarryMedia = null }) {
  const sec = section(tr, 'circles');
  const circles = model.circles || [];
  if (!circles.length) {
    sec.appendChild(el('p', 'cc-mij__empty-note', tr('circle.mij.no_circles')));
    return sec;
  }

  const panel = el('div', 'cc-mij__panel');
  const wrap = el('div', 'cc-mij__table-wrap');
  const table = el('table', 'cc-mij__table');
  const thead = document.createElement('thead');
  const headRow = document.createElement('tr');
  for (const col of ['col_circle', 'col_persona', 'col_key', 'col_level', 'col_shared', 'col_charter']) {
    headRow.appendChild(el('th', null, tr(`circle.mij.${col}`)));
  }
  headRow.appendChild(el('th', null, ''));    // action column (withdraw / push)
  thead.appendChild(headRow);
  table.appendChild(thead);
  const tbody = document.createElement('tbody');

  const charterCell = (circle, key) => {
    if (!circle.charter) return el('td', 'cc-mij__cell-charter cc-mij__empty', tr('circle.mij.charter_none'));
    const req = circle.charter.requests.find((r) => r.key === key);
    return el('td', 'cc-mij__cell-charter', req
      ? tr('circle.mij.charter_max', { rung: req.maxRung ? tr(`circle.mij.rung.${req.maxRung}`, { defaultValue: req.maxRung }) : '' }).trim()
      : '');
  };

  // the circle's name, with what it calls the person when that is a name chosen for it (the join's mask)
  const circleCell = (c) => {
    const td = el('td', 'cc-mij__cell-circle', c.name);
    if (c.chosenName) td.appendChild(el('div', 'cc-mij__called-here', tr('circle.mij.called_here', { name: c.chosenName })));
    return td;
  };
  for (const c of circles) {
    if (!c.rows.length) {
      const trEl = document.createElement('tr');
      trEl.dataset.circleId = c.circleId;
      trEl.appendChild(circleCell(c));
      const empty = el('td', 'cc-mij__empty', tr('circle.mij.nothing_shared'));
      empty.colSpan = 6;
      trEl.appendChild(empty);
      // …and TAKING IT BACK: nothing is disclosed here any more, but the circle still holds what I said
      // last time — so this is the one place the withdrawal can be pushed. Same op as sharing (an empty release
      // is a real statement: the lane carries `{}` as a clear), different word.
      const action = el('td', 'cc-mij__cell-action');
      if (c.canWithdraw && typeof onShareToCircle === 'function') {
        const stop = el('button', 'cc-btn cc-btn--quiet cc-mij__stop-sharing', tr('circle.mij.stop_sharing'));
        stop.type = 'button';
        const status = el('span', 'cc-mij__share-status');
        stop.addEventListener('click', async () => {
          stop.disabled = true;
          status.textContent = tr('circle.aboutme.sharing_now');
          let res;
          try { res = await onShareToCircle(c.circleId, model.defaultId); }
          catch (err) { res = { ok: false, reason: err?.message ?? String(err) }; }
          const said = shareOutcome(res, { stopping: true });
          status.textContent = tr(said.key, said.params);
          stop.disabled = false;
        });
        action.append(stop, status);
      }
      trEl.appendChild(action);
      tbody.appendChild(trEl);
    }
    let prevPersona = null;
    c.rows.forEach((r, i) => {
      const trEl = document.createElement('tr');
      trEl.dataset.circleId = c.circleId;
      trEl.dataset.key = r.key;
      trEl.appendChild(i === 0 ? circleCell(c) : el('td', 'cc-mij__cell-circle', ''));
      const firstOfGroup = r.personaId !== prevPersona;
      trEl.appendChild(el('td', null, firstOfGroup ? (r.personaName ?? tr(r.personaNameKey)) : ''));
      prevPersona = r.personaId;
      const keyCell = el('td', 'cc-mij__key', tr(`circle.aboutme.key.${r.key}`, { defaultValue: r.key }));
      // a picture disclosed to a circle that cannot carry it: the row stays (it is the person's intent), and says so
      if (mediaRefusedHere(r.key, c.circleId, canCarryMedia)) {
        keyCell.appendChild(el('span', 'cc-mij__not-here', tr('circle.mij.picture_not_here')));
      }
      trEl.appendChild(keyCell);
      trEl.appendChild(el('td', 'cc-mij__cell-level',
        r.rung ? tr(`circle.mij.rung.${r.rung}`, { defaultValue: r.rung }) : tr('circle.mij.level_all')));
      const relDisp = (r.l10n && r.released != null)
        ? tr(`${r.l10n}.${r.released}`, { defaultValue: r.released })
        : r.released;
      trEl.appendChild(el('td', r.released != null ? 'cc-mij__cell-released' : 'cc-mij__empty', relDisp ?? '—'));
      trEl.appendChild(charterCell(c, r.key));

      const action = el('td', 'cc-mij__cell-action');
      if (firstOfGroup && typeof onShareToCircle === 'function') {
        // Push this persona's current release to the circle roster (the toggles
        // only change LOCAL intent — this makes the circle actually see it).
        const push = el('button', 'cc-btn cc-btn--quiet', tr('circle.aboutme.share_to_circle'));
        push.type = 'button';
        const status = el('span', 'cc-mij__share-status');
        push.addEventListener('click', async () => {
          push.disabled = true;
          status.textContent = tr('circle.aboutme.sharing_now');
          let res;
          try { res = await onShareToCircle(c.circleId, r.personaId); }
          catch (err) { res = { ok: false, reason: err?.message ?? String(err) }; }
          const said = shareOutcome(res);
          status.textContent = tr(said.key, said.params);
          push.disabled = false;
        });
        action.append(push, status);
      }
      if (typeof onToggleDisclosure === 'function') {
        const remove = el('button', 'cc-mij__row-remove', '×');
        remove.type = 'button';
        remove.title = tr('circle.mij.share_remove', { key: r.key });
        remove.setAttribute('aria-label', tr('circle.mij.share_remove', { key: r.key }));
        remove.addEventListener('click', () => onToggleDisclosure(c.circleId, r.key, false, r.personaId));
        action.appendChild(remove);
      }
      trEl.appendChild(action);
      tbody.appendChild(trEl);
    });

    // Dashed add-affordance: share one more general-persona property here.
    if (c.addable.length && typeof onToggleDisclosure === 'function') {
      const trEl = document.createElement('tr');
      trEl.dataset.circleId = c.circleId;
      const td = document.createElement('td');
      td.colSpan = 7;
      const add = el('button', 'cc-mij__add-share', tr('circle.mij.share_add'));
      add.type = 'button';
      add.addEventListener('click', () => {
        const open = td.querySelector('.cc-mij__form');
        if (open) { open.remove(); return; }
        const form = el('div', 'cc-mij__form');
        for (const key of c.addable) {
          const btn = el('button', 'cc-btn', tr(`circle.aboutme.key.${key}`, { defaultValue: key }));
          btn.type = 'button';
          btn.addEventListener('click', () => onToggleDisclosure(c.circleId, key, true, model.defaultId));
          form.appendChild(btn);
        }
        td.appendChild(form);
      });
      td.appendChild(add);
      trEl.appendChild(td);
      tbody.appendChild(trEl);
    }
  }

  table.appendChild(tbody);
  wrap.appendChild(table);
  panel.appendChild(wrap);
  sec.appendChild(panel);

  // "USE FOR MATCHING", a line per driver per circle (the model's `matching` rows): off · quiet · notify. It is about
  // what THIS phone compares with what is posted there, whether or not the circle sees the driver.
  for (const c of circles) {
    if (!c.matching?.length) continue;
    const box = el('div', 'cc-mij__panel cc-mij__matching');
    box.dataset.circleId = c.circleId;
    box.appendChild(el('div', 'cc-mij__matching-title', tr('circle.mij.matching_title', { circle: c.name })));
    box.appendChild(el('p', 'cc-mij__matching-note', tr('circle.mij.matching_note')));
    for (const m of c.matching) {
      const row = el('div', 'cc-mij__matching-row');
      row.dataset.key = m.key;
      row.appendChild(el('span', 'cc-mij__matching-what', m.text));
      const modes = el('span', 'cc-mij__matching-modes');
      modes.setAttribute('role', 'group');
      modes.setAttribute('aria-label', tr('circle.mij.matching_for', { what: m.text }));
      for (const mode of MATCH_MODES) {
        const btn = el('button', `cc-mij__matching-mode${mode === m.mode ? ' is-active' : ''}`, tr(`circle.mij.match_mode.${mode}`));
        btn.type = 'button';
        btn.dataset.mode = mode;
        btn.setAttribute('aria-pressed', String(mode === m.mode));
        if (typeof onSetMatchMode === 'function') btn.addEventListener('click', () => onSetMatchMode(c.circleId, m.key, mode, m.personaId));
        else btn.disabled = true;
        modes.appendChild(btn);
      }
      row.appendChild(modes);
      // nobody chose: the value shown is the usual one for this kind of driver, and it says so
      if (!m.chosen) row.appendChild(el('span', 'cc-mij__matching-usual', tr('circle.mij.matching_usual')));
      box.appendChild(row);
    }
    sec.appendChild(box);
  }

  // "PEOPLE MAY ASK ME", a line per offering this circle sees (the model's `asking` rows): on or off. It decides where a
  // question about it lands, not who may write.
  for (const c of circles) {
    if (!c.asking?.length) continue;
    const box = el('div', 'cc-mij__panel cc-mij__matching cc-mij__asking');
    box.dataset.circleId = c.circleId;
    box.appendChild(el('div', 'cc-mij__matching-title', tr('circle.mij.asking_title', { circle: c.name })));
    box.appendChild(el('p', 'cc-mij__matching-note', tr('circle.mij.asking_note')));
    for (const a of c.asking) {
      const row = el('div', 'cc-mij__matching-row');
      row.dataset.key = a.key;
      row.appendChild(el('span', 'cc-mij__matching-what', a.text));
      const group = el('span', 'cc-mij__matching-modes');
      group.setAttribute('role', 'group');
      group.setAttribute('aria-label', tr('circle.mij.asking_for', { what: a.text }));
      for (const on of [false, true]) {
        const btn = el('button', `cc-mij__matching-mode${on === a.on ? ' is-active' : ''}`, tr(`circle.mij.may_ask.${on ? 'yes' : 'no'}`));
        btn.type = 'button';
        btn.dataset.on = String(on);
        btn.setAttribute('aria-pressed', String(on === a.on));
        if (typeof onSetMayAsk === 'function') btn.addEventListener('click', () => onSetMayAsk(c.circleId, a.key, on, a.personaId));
        else btn.disabled = true;
        group.appendChild(btn);
      }
      row.appendChild(group);
      box.appendChild(row);
    }
    sec.appendChild(box);
  }

  // the labels the person stopped matching on ("not for me" under a match), with the way back; this device only
  if (stoppedLabels.length) {
    const box = el('div', 'cc-mij__panel cc-mij__matching cc-mij__stopped');
    box.appendChild(el('div', 'cc-mij__matching-title', tr('circle.match.stopped_title')));
    for (const label of stoppedLabels) {
      const btn = el('button', 'cc-mij__matching-mode', tr('circle.match.stopped_resume', { label }));
      btn.type = 'button';
      btn.dataset.label = label;
      if (typeof onResumeLabel === 'function') btn.addEventListener('click', () => onResumeLabel(label));
      else btn.disabled = true;
      box.appendChild(btn);
    }
    sec.appendChild(box);
  }
  return sec;
}
