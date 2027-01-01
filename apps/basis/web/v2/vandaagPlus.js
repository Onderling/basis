/**
 * basis v2 — Vandaag's "+" sheet (web DOM renderer): the person's own acts (the own-scope attach entries), a free line
 * at the top that fills them ("notitie: melk", "afspraak morgen 14:00 tandarts"), the fields, Save — and, opened on an
 * own row, Remove (and, for an act that shares, the contacts to share it with). Painted from the shared model (`PLUS_ACTS`); what a save, a read or a removal does is the host's.
 * Pure render.
 */
import { PLUS_ACTS, plusLabel, plusCardWords, plusCardRows, plusCardNoLabel, plusMomentNeedsTime, plusAskTime, plusAnswerLineShown } from '../../src/v2/vandaagPlus.js';
import { sendCardWords } from '../../src/v2/sentUnaskedRow.js';
import { replyFor, replyQuoteWords } from '../../src/v2/passedReply.js';
import { heldCardOpen } from '../../src/v2/connectionYes.js';
import { translatorOr } from '../../src/locales/translatorOr.js';
import { sectionsOf } from '../../src/v2/screenSections.js';
import { ASSISTANT_TABS, assistantTabFor, assistantSectionsOf, assistantAsksSelf } from '../../src/v2/assistantTabs.js';

export function renderVandaagPlus(container, { t, lang = 'nl', routeLine = null, actId = null, values = {}, line = '', editing = false, error = null, onPick, onSave, onRead, onRemove, onClose,
  // opened on an own row whose act shares ("Delen met…"): the contacts it can go to, and what a pick does
  shareTargets = null, onShare,
  // several selves ticked in the header: the sheet asks which one this is written as (`selves`: [{id, name}])
  selves = null, asSelf = null, onPickSelf,
  // the line reads to an act more than one circle holds: the card (`{line, to: [{circleId, name}]}`) — a pick runs it in
  // that circle (`onCircleRun(circleId)`), Cancel drops it (`onCircleCancel`); `done`: the line an act that ran says
  circleCard = null, onCircleRun, onCircleCancel, done = null,
  // the question before sensitive text goes to a company's model (the door's `askSend`), and its answer
  sendCard = null, onSendAnswer,
  // the own acts in the order to offer them (most used first: `orderedPlusActs`); absent, the declared order
  acts = PLUS_ACTS,
  // Vastgezet: the pins to paint (`paintablePins`, each with its `label` and `key`); a tap → `onOpenPin(pin)`, × →
  // `onUnpin(key)`; `pinnedActIds` marks the own acts already pinned (☆ / ★ toggles through `onTogglePin(actId)`)
  pinned = [], onOpenPin, onUnpin, pinnedActIds = [], onTogglePin,
  // the kept conversation (`createPlusThread(...).turns()`: `{who, text}`, oldest first) and how to empty it
  turns = [], onForget,
  // a connected program's card among the turns (`heldCardOpen`): its Yes / No → `onHeldAnswer(held, yes)`
  onHeldAnswer,
  // the replies to lines passed on, each a quote from its own thread (`passedReply.js`), and the way there
  replies = [], onOpenReply,
  // what the "+" says as it opens (the door's `opening()`): `{intro: {lines, tryLabel, examples}}` the first time, `{news}`
  // once for the circles joined since, else nothing. A tap on an example puts it in the line; it does not send.
  opening = null,
  // what can be typed here: `suggestFor(value)` → the lines to offer (shared `plusSuggest` over the sheet's pool)
  suggestFor = null,
  // the assistant panel's two tabs (`assistantTabs.js`): the one the person last chose, and what a tap on a tab does
  tab = null, onTab } = {}) {
  if (!container) return container;
  const tr = translatorOr(t, 'vandaagPlus.js');
  container.innerHTML = '';
  container.classList.add('circle-vandaag-plus');   // beside the host's card class (its theme colours), never over it
  const title = document.createElement('h3');
  title.textContent = tr(editing ? 'circle.vandaag.plus_edit' : 'circle.vandaag.plus');
  container.appendChild(title);
  // which tab shows (an open form shows on Maken, where it is painted), and the two tabs under the title
  const shown = assistantTabFor({ chosen: tab, actId, editing });
  if (!editing) {
    const strip = document.createElement('div');
    strip.className = 'circle-vandaag-plus__tabs';
    strip.setAttribute('role', 'tablist');
    for (const x of ASSISTANT_TABS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'cc-btn cc-btn--ghost circle-vandaag-plus__tab';
      b.dataset.tab = x.id;
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', String(x.id === shown));
      b.textContent = tr(x.labelKey);
      b.addEventListener('click', () => onTab?.(x.id));
      strip.appendChild(b);
    }
    container.appendChild(strip);
  }
  const inShown = new Set(assistantSectionsOf(shown));
  // the sheet's DECLARED sections (`screenSections.js` plusSheet), in order, each by its id (= `data-section`)
  const sec = {};
  for (const d of sectionsOf('plusSheet')) {
    const el = document.createElement('div');
    el.className = 'circle-vandaag-plus__section';
    el.dataset.section = d.id;
    if (d.titleKey) { const h = document.createElement('h4'); h.textContent = tr(d.titleKey); el.appendChild(h); }
    container.appendChild(el);
    sec[d.id] = el;
  }
  const act = PLUS_ACTS.find((a) => a.id === actId) ?? null;
  const asking = assistantAsksSelf({ selves, asSelf });
  if (asking) {
    const ask = document.createElement('p');
    ask.textContent = tr('circle.vandaag.plus_as');
    container.appendChild(ask);
    for (const self of selves) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'cc-btn cc-btn--quiet circle-vandaag-plus__self';
      b.dataset.self = self.id;
      b.textContent = self.id === 'default' ? tr('circle.switcher.you') : (self.name || self.id);
      b.addEventListener('click', () => onPickSelf?.(self.id));
      container.appendChild(b);
    }
  } else {
    // which route answers this conversation, and whether it is confidential (the shared line, `plusRouteLine`)
    if (!editing && routeLine && shown === 'gesprek') {
      const route = document.createElement('p');
      route.className = 'circle-vandaag-plus__route';
      route.textContent = routeLine;
      container.appendChild(route);
    }
    // what the "+" says as it opens: what it is, with examples from what the person has; or, once, what is new
    if (!editing && (opening?.intro || opening?.news)) {
      const box = document.createElement('div');
      box.className = 'circle-vandaag-plus__opening';
      const say = (text, cls) => { const p = document.createElement('p'); p.className = cls; p.textContent = text; box.appendChild(p); };
      if (opening.news) say(opening.news, 'circle-vandaag-plus__news');
      if (opening.intro) {
        for (const l of opening.intro.lines ?? []) say(l, 'circle-vandaag-plus__intro');
        const tryRow = document.createElement('p');
        tryRow.className = 'circle-vandaag-plus__try';
        tryRow.appendChild(document.createTextNode(`${opening.intro.tryLabel ?? ''} `));
        for (const ex of opening.intro.examples ?? []) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'cc-btn cc-btn--quiet circle-vandaag-plus__example';
          b.textContent = ex;
          b.addEventListener('click', () => {
            const input = container.querySelector('.circle-vandaag-plus__line');
            if (input) { input.value = ex; input.focus(); }
          });
          tryRow.appendChild(b);
        }
        box.appendChild(tryRow);
      }
      sec['plus-thread'].appendChild(box);
    }
    // the conversation so far: what the person said and what the "+" answered, kept across opens
    if (!editing && Array.isArray(turns) && turns.length) {
      const list = document.createElement('ol');
      list.className = 'circle-vandaag-plus__thread';
      list.setAttribute('aria-label', tr('circle.vandaag.plus_thread'));
      for (const turn of turns) {
        const li = document.createElement('li');
        li.className = `circle-vandaag-plus__turn circle-vandaag-plus__turn--${turn.who === 'you' ? 'you' : 'assistant'}`;
        li.textContent = turn.text;
        list.appendChild(li);
        if (typeof onHeldAnswer === 'function' && heldCardOpen(turn, turns)) list.appendChild(heldCardButtons(turn.held, { tr, onHeldAnswer }));
        const q = replyFor(turn, replies);
        if (q) list.appendChild(replyQuote(q, { tr, onOpenReply }));
      }
      sec['plus-thread'].appendChild(list);
      if (typeof onForget === 'function') {
        const f = document.createElement('button');
        f.type = 'button';
        f.className = 'cc-btn cc-btn--quiet circle-vandaag-plus__forget';
        f.textContent = tr('circle.vandaag.plus_forget');
        f.addEventListener('click', () => onForget());
        sec['plus-thread'].appendChild(f);
      }
    }
    // the free line: say it; what was understood picks the act and fills the fields below (editable before Save)
    if (!editing && typeof onRead === 'function') {
      const lf = document.createElement('form');
      lf.className = 'circle-vandaag-plus__lineform';
      const li = document.createElement('input');
      li.type = 'text';
      li.className = 'circle-vandaag-plus__line';
      li.setAttribute('autocapitalize', 'none');   // a line can be a command or a list item: what was typed stays as typed
      li.value = line ?? '';
      li.placeholder = tr('circle.vandaag.plus_line_ph');
      li.setAttribute('aria-label', tr('circle.vandaag.plus_line_ph'));
      // with a form open the line shows what was said but takes no typing or focus: the form below has them
      if (act) { li.readOnly = true; li.tabIndex = -1; }
      lf.appendChild(li);
      // Enter reads it, and so does the button beside it (a phone keyboard's Enter is not where a person looks)
      const go = document.createElement('button');
      go.type = 'submit';
      go.className = 'cc-btn cc-btn--primary circle-vandaag-plus__read';
      go.textContent = tr('circle.vandaag.plus_line_read');
      lf.appendChild(go);
      lf.addEventListener('submit', (e) => { e.preventDefault(); onRead(li.value); });
      sec['plus-line'].appendChild(lf);
      // as the person types: the lines the "+" reads here that start with it; a tap puts one in the line to finish
      if (typeof suggestFor === 'function' && !act) {
        const ul = document.createElement('ul');
        ul.className = 'circle-vandaag-plus__suggest';
        const show = () => {
          ul.innerHTML = '';
          for (const s of suggestFor(li.value) ?? []) {
            const item = document.createElement('li');
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'cc-btn cc-btn--quiet circle-vandaag-plus__suggestion';
            b.textContent = s;
            b.addEventListener('click', () => { li.value = s; show(); li.focus(); });
            item.appendChild(b);
            ul.appendChild(item);
          }
        };
        li.addEventListener('input', show);
        sec['plus-line'].appendChild(ul);
        show();
      }
    }
  }
  if (asking) {
    /* the self is asked first */
  } else if (!act) {
    for (const a of acts) {
      // one row per act: the act, and its ☆ inside the row
      const row = document.createElement('span');
      row.className = 'circle-vandaag-plus__act-row';
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'cc-btn cc-btn--quiet circle-vandaag-plus__act';
      b.dataset.act = a.id;
      b.textContent = plusLabel(tr, a);
      b.addEventListener('click', () => onPick?.(a.id));
      row.appendChild(b);
      if (typeof onTogglePin === 'function') {
        const on = pinnedActIds.includes(a.id);
        const star = document.createElement('button');
        star.type = 'button';
        star.className = 'cc-btn cc-btn--ghost circle-vandaag-plus__pin';
        star.dataset.act = a.id;
        star.dataset.pinned = String(on);
        star.textContent = on ? '★' : '☆';
        star.setAttribute('aria-label', tr(on ? 'circle.vandaag.unpin' : 'circle.vandaag.pin'));
        star.addEventListener('click', () => onTogglePin(a.id));
        row.appendChild(star);
      }
      sec['plus-own'].appendChild(row);
    }
  } else {
    const form = document.createElement('form');
    form.className = 'circle-vandaag-plus__form';
    form.dataset.act = act.id;
    const inputs = {};
    // a day was said but no time: the form asks for the time on that day, and Save waits for it (never a time filled in)
    const askTimeOn = plusMomentNeedsTime(act, values);
    for (const f of act.fields) {
      const label = document.createElement('label');
      label.textContent = f.labelKey ? tr(f.labelKey) : f.name;
      const input = document.createElement('input');
      input.type = f.kind === 'datetime' ? 'datetime-local' : 'text';
      input.name = f.name;
      if (f.kind === 'datetime' && askTimeOn) {
        // the picker opens on the day that was said; the field stays empty until a time is chosen
        Object.assign(input, { min: `${askTimeOn}T00:00`, max: `${askTimeOn}T23:59`, required: true });
        const ask = document.createElement('span');
        ask.className = 'circle-vandaag-plus__ask-time';
        ask.textContent = ` ${plusAskTime(act, values, { t: tr, lang })}`;
        label.appendChild(ask);
      } else if (values?.[f.name] != null) input.value = values[f.name];
      input.className = `circle-vandaag-plus__${f.name}`;
      label.appendChild(input);
      form.appendChild(label);
      inputs[f.name] = input;
    }
    const save = document.createElement('button');
    save.type = 'submit';
    save.className = 'cc-btn cc-btn--quiet circle-vandaag-plus__save';
    save.textContent = tr('circle.vandaag.plus_save');
    form.appendChild(save);
    // opened on an own row: take it away
    if (editing && typeof onRemove === 'function') {
      const rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'cc-btn cc-btn--quiet circle-vandaag-plus__remove';
      rm.textContent = tr('circle.vandaag.plus_remove');
      rm.addEventListener('click', () => onRemove(act.id));
      form.appendChild(rm);
    }
    // …and share it with a contact: one button per contact a pair circle connects
    if (editing && act.share && typeof onShare === 'function' && Array.isArray(shareTargets)) {
      const share = document.createElement('div');
      share.className = 'circle-vandaag-plus__share';
      const head = document.createElement('p');
      head.textContent = tr(`circle.button.${act.appOrigin}.${act.share}`);
      share.appendChild(head);
      if (!shareTargets.length) {
        const none = document.createElement('p');
        none.className = 'circle-vandaag-plus__share-none';
        none.textContent = tr('circle.vandaag.plus_share_none');
        share.appendChild(none);
      }
      for (const c of shareTargets) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'cc-btn cc-btn--quiet circle-vandaag-plus__share-to';
        b.dataset.contact = c.id;
        b.textContent = c.label;
        b.addEventListener('click', () => onShare(act.id, c.id));
        share.appendChild(b);
      }
      form.appendChild(share);
    }
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      onSave?.(act.id, Object.fromEntries(Object.entries(inputs).map(([k, el]) => [k, el.value])));
    });
    sec['plus-own'].appendChild(form);
  }
  // Vastgezet — on a fresh sheet: own pins choose their act here; a bookmark OPENS its circle with that op (never runs it)
  if (!editing && !asking && !act) {
    for (const p of Array.isArray(pinned) ? pinned : []) {
      const row = document.createElement('span');
      row.className = 'circle-vandaag-plus__pinned';
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'cc-btn cc-btn--quiet circle-vandaag-plus__pinned-open';
      b.dataset.pin = p.key;
      b.textContent = p.label;
      b.addEventListener('click', () => onOpenPin?.(p));
      row.appendChild(b);
      if (typeof onUnpin === 'function') {
        const x = document.createElement('button');
        x.type = 'button';
        x.className = 'cc-btn cc-btn--ghost circle-vandaag-plus__unpin';
        x.textContent = '×';
        x.setAttribute('aria-label', tr('circle.vandaag.unpin'));
        x.addEventListener('click', () => onUnpin(p.key));
        row.appendChild(x);
      }
      sec['plus-pinned'].appendChild(row);
    }
  }
  // a section with nothing in it is not shown (its heading over nothing would be noise)
  for (const el of Object.values(sec)) if (!el.querySelector('button, form, input')) el.hidden = true;
  // a section of the other tab is not shown
  for (const [id, el] of Object.entries(sec)) if (!inShown.has(id)) el.hidden = true;
  if (circleCard && Array.isArray(circleCard.to) && circleCard.to.length) {
    const box = document.createElement('div');
    box.className = 'circle-vandaag-plus__card';
    const q = document.createElement('p');
    // the shared wording: the own place confirms the act; a choice of places asks which (phone twin: VandaagPlusModal)
    const words = plusCardWords(circleCard, { t: tr });
    q.textContent = words.question;
    box.appendChild(q);
    // what the yes runs with, one row per value, in the op's own words (shared rows; phone twin: the same rows)
    for (const row of plusCardRows(circleCard, { t: tr })) {
      const p = document.createElement('p');
      p.className = 'circle-vandaag-plus__card-row';
      p.textContent = row;
      box.appendChild(p);
    }
    // "next time without asking", where the card offers it (shared words; phone twin: the same box)
    const again = words.remember ? document.createElement('input') : null;
    if (again) again.type = 'checkbox';   // sets: op:setSentUnasked — with the button pressed, for its place
    for (const r of circleCard.to) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'cc-btn cc-btn--quiet circle-vandaag-plus__card-in';
      b.dataset.circleId = r.circleId ?? r.contactId;
      b.textContent = words.labelFor(r);
      b.addEventListener('click', () => onCircleRun?.(r.ref ?? r.circleId, { remember: again?.checked === true }));
      box.appendChild(b);
    }
    const no = document.createElement('button');
    no.type = 'button';
    no.className = 'cc-btn cc-btn--quiet circle-vandaag-plus__card-no';
    no.textContent = plusCardNoLabel(circleCard, { t: tr });
    no.addEventListener('click', () => onCircleCancel?.());
    box.appendChild(no);
    if (again) {
      const label = document.createElement('label');
      again.className = 'circle-vandaag-plus__card-remember';
      label.append(again, ` ${words.remember}`);
      box.appendChild(label);
    }
    container.appendChild(box);
  }
  // the question before sending (shared words: sendCardWords; phone twin: VandaagPlusModal)
  if (sendCard) {
    const words = sendCardWords(sendCard, { t: tr });
    const box = document.createElement('div');
    box.className = 'circle-vandaag-plus__card circle-vandaag-plus__send';
    for (const text of [words.question, ...words.found, words.limit]) {
      const p = document.createElement('p');
      p.textContent = text;
      box.appendChild(p);
    }
    const again = document.createElement('label');
    const tick = document.createElement('input');
    tick.type = 'checkbox';   // sets: op:setSentUnasked — with the answer pressed, for the kinds on the card
    tick.className = 'circle-vandaag-plus__send-remember';
    again.append(tick, ` ${words.remember}`);
    for (const a of words.answers) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'cc-btn cc-btn--quiet circle-vandaag-plus__send-answer';
      b.dataset.how = a.how;
      b.textContent = a.label;
      b.addEventListener('click', () => onSendAnswer?.({ how: a.how, remember: tick.checked }));
      box.appendChild(b);
    }
    box.appendChild(again);
    container.appendChild(box);
  }
  // an answer or error the thread already holds is not said twice (shared rule: plusAnswerLineShown)
  if (plusAnswerLineShown(done, turns)) {
    const p = document.createElement('p');
    p.className = 'circle-vandaag-plus__done';
    p.textContent = done;
    container.appendChild(p);
  }
  if (plusAnswerLineShown(error, turns)) {
    const p = document.createElement('p');
    p.className = 'circle-vandaag-plus__error';
    p.textContent = error;
    container.appendChild(p);
  }
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'cc-btn cc-btn--ghost circle-vandaag-plus__close';   // the way out, not one of the acts
  close.textContent = tr('circle.vandaag.done');
  close.addEventListener('click', () => onClose?.());
  container.appendChild(close);
  // the line in view when the sheet opens and after each turn (it is painted again then): a long thread above it must
  // not leave the person looking at old turns with the line below the fold (phone twin: VandaagPlusModal's scrollTo).
  // Guarded: a layout-less DOM (tests) has no scrollIntoView, and the sheet may not be attached yet on this frame.
  const lineEl = container.querySelector('.circle-vandaag-plus__line');
  if (lineEl && !editing && shown === 'gesprek' && typeof lineEl.scrollIntoView === 'function') {
    const bring = () => { try { lineEl.scrollIntoView({ block: 'nearest' }); } catch { /* layout-less DOM */ } };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(bring); else bring();
  }
  return container;
}
/** Somebody else's words in the conversation, marked as theirs (shared words: replyQuoteWords; phone twin: VandaagPlusModal). */
function replyQuote(q, { tr, onOpenReply }) {
  const words = replyQuoteWords(q, { t: tr });
  const li = document.createElement('li');
  li.className = 'circle-vandaag-plus__reply';
  const from = document.createElement('p');
  from.textContent = words.from;
  const said = document.createElement('blockquote');
  said.textContent = words.text;
  const open = document.createElement('button');
  open.type = 'button';
  open.className = 'cc-btn cc-btn--quiet circle-vandaag-plus__reply-open';
  open.textContent = words.open;
  open.addEventListener('click', () => onOpenReply?.(q));
  li.append(from, said, open);
  return li;
}


/** A waiting card's Yes and No (phone twin: VandaagPlusModal's card row). */
function heldCardButtons(held, { tr, onHeldAnswer }) {
  const row = document.createElement('li');
  row.className = 'circle-vandaag-plus__held';
  for (const [yes, key] of [[true, 'circle.mydata.connection_yes_yes'], [false, 'circle.mydata.connection_yes_no']]) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `cc-btn ${yes ? 'cc-btn--primary' : 'cc-btn--ghost'} circle-vandaag-plus__held-${yes ? 'yes' : 'no'}`;
    b.textContent = tr(key);
    b.addEventListener('click', () => { for (const x of row.querySelectorAll('button')) x.disabled = true; onHeldAnswer(held, yes); });
    row.appendChild(b);
  }
  return row;
}
