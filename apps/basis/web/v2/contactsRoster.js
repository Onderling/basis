/**
 * basis v2 — contacts roster (web DOM renderer, feedback-extension).
 *
 * Pure render over the contact rows `listContacts` produces; the host injects
 * data + `t` + an `onOpen(contactId)` handler. Mirrors `renderCircleLauncher`'s
 * shape (no data fetching, no agent) so it stays unit-testable under happy-dom.
 * A bot row is tagged + shows its exposed-skill count (the commands available
 * in that thread); tapping a row opens its 1:1 DM thread.
 */

import { translatorOr } from '../../src/locales/translatorOr.js';
import { splitShownHidden } from '../../src/v2/contactsSource.js';
import { contactRowView } from '../../src/v2/listRows.js';
import { paintFace } from './faceView.js';
import { paintListRow, paintListHeader, applyNameFilter, carryFilter } from './listRow.js';
import { openAddWindow } from './addWindow.js';

export function renderContactsRoster(container, { contacts = [], unread = {}, t, onOpen, addWindow = null, onAddRow = null, onAddText = null, resolvePictureFor = null, onBlocked = null, requests = [], onAccept = null, onIgnore = null, onBlock = null, questions = [], onQuestion = null } = {}) {
  if (!container) return container;
  const tr = translatorOr(t, 'contactsRoster.js');
  const carried = carryFilter(container, 'contacts');
  container.innerHTML = '';
  container.className = 'cc-contacts';

  // THE HEADER, the same as Circles' (one row, one header): the title, the name filter, the one "+ Add". ONE way in
  // (Frits 2026-11-20): a person's card, an invite or a bot's address — the pasted text says which. "+ Add" opens the
  // window the manifest declares (Frits's point a, 2026-12-23: a window, not the bar in the list): the field with one
  // "Add", and "Show my own card"
  const noneText = (query) => tr('circle.contacts.filter_none', { query });
  container.appendChild(paintListHeader({ list: 'contacts',
    title: tr('circle.contacts.title'),
    titleClass: 'cc-contacts__title',
    filterHint: contacts.length ? tr('circle.contacts.filter_hint') : null,
    query: carried.query,
    onQuery: (q) => applyNameFilter(container, q, { noneText }),
    button: addWindow && typeof onAddText === 'function'
      ? { label: tr(addWindow.buttonKey), className: 'cc-contacts__add', onPress: () => openAddWindow(addWindow, { t: tr, onRow: onAddRow, onText: onAddText }) }
      : null,
  }));

  // THE REQUESTS (first messages from people not chosen): at the top, only when there is one. Open ones first, each with
  // Accept · Ignore · Block on this device; ignored ones fold into one line and can still be accepted. The name is what
  // the sender's card SAYS (unverified); the rows come from the shared projection (`messageRequestRows`).
  const openRequests = (requests ?? []).filter((r) => !r.ignored);
  const ignoredRequests = (requests ?? []).filter((r) => r.ignored);
  if (openRequests.length || ignoredRequests.length) {
    const section = document.createElement('section');
    section.className = 'cc-requests';
    const title = document.createElement('h3');
    title.className = 'cc-requests__title';
    title.textContent = tr('circle.contacts.requests.title');
    section.appendChild(title);
    const requestRow = (r, { ignored }) => {
      const li = document.createElement('li');
      li.className = `cc-requests__row${ignored ? ' is-ignored' : ''}`;
      li.dataset.from = r.from;
      const name = document.createElement('span');
      name.className = 'cc-requests__name';
      name.textContent = r.name ? tr(r.label, { name: r.name }) : tr(r.label);   // the shared row decides which (messageRequestRows)
      li.appendChild(name);
      if (r.firstLine) {
        const line = document.createElement('span');
        line.className = 'cc-requests__line';
        line.textContent = r.firstLine;
        li.appendChild(line);
      }
      // what the held messages could not keep (the text cut, a file left off): one plain line each
      for (const key of r.notes ?? []) {
        const note = document.createElement('span');
        note.className = 'cc-requests__note';
        note.textContent = tr(key);
        li.appendChild(note);
      }
      const btns = document.createElement('span');
      btns.className = 'cc-requests__acts';
      const act = (key, labelKey, fn) => {
        if (typeof fn !== 'function') return;
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `cc-btn ${key === 'block' ? 'cc-btn--danger' : 'cc-btn--quiet'} cc-requests__act cc-requests__act--${key}`;
        b.dataset.act = key;
        b.textContent = tr(labelKey);
        b.addEventListener('click', () => fn());
        btns.appendChild(b);
      };
      act('accept', 'circle.contacts.requests.accept', onAccept && (() => onAccept(r.from)));
      if (!ignored) act('ignore', 'circle.contacts.requests.ignore', onIgnore && (() => onIgnore(r.from)));
      act('block', 'circle.contacts.requests.block', onBlock && (() => onBlock(r.from, r.name)));
      li.appendChild(btns);
      return li;
    };
    if (openRequests.length) {
      const ul = document.createElement('ul');
      ul.className = 'cc-requests__list';
      for (const r of openRequests) ul.appendChild(requestRow(r, { ignored: false }));
      section.appendChild(ul);
    }
    if (ignoredRequests.length) {
      const fold = document.createElement('details');
      fold.className = 'cc-requests__ignored';
      const summary = document.createElement('summary');
      summary.textContent = tr('circle.contacts.requests.ignored_fold', { n: ignoredRequests.length });
      fold.appendChild(summary);
      const ul = document.createElement('ul');
      ul.className = 'cc-requests__list';
      for (const r of ignoredRequests) ul.appendChild(requestRow(r, { ignored: true }));
      fold.appendChild(ul);
      section.appendChild(fold);
    }
    container.appendChild(section);
  }

  // QUESTIONS ABOUT WHAT YOU OFFER, under the requests and only when there is one: who asked (their name in that
  // circle), about which offering, the question, and what the person can still do (the shared rows, `offeringAskRows`).
  // "Answer" opens a field in the row; the answer is kept with the question.
  if ((questions ?? []).length) {
    const section = document.createElement('section');
    section.className = 'cc-requests cc-questions';
    const title = document.createElement('h3');
    title.className = 'cc-requests__title';
    title.textContent = tr('circle.contacts.questions.title');
    section.appendChild(title);
    const ul = document.createElement('ul');
    ul.className = 'cc-requests__list';
    for (const q of questions) {
      const li = document.createElement('li');
      li.className = `cc-requests__row cc-questions__row is-${q.state}`;
      li.dataset.question = q.id;
      const line = (cls, text) => { const el = document.createElement('span'); el.className = cls; el.textContent = text; li.appendChild(el); return el; };
      line('cc-requests__name', tr(q.label, { name: q.name ?? '', circle: q.circle ?? '' }));
      line('cc-requests__note cc-questions__about', tr('circle.contacts.questions.about', { offering: q.offering }));
      if (q.text) line('cc-requests__line', q.text);
      if (q.stateLabel) line('cc-requests__note cc-questions__state', tr(q.stateLabel));
      if (q.answer) line('cc-requests__line cc-questions__answer', tr('circle.contacts.questions.your_answer', { answer: q.answer }));
      if (q.noteLabel) line('cc-requests__note cc-questions__note', tr(q.noteLabel));
      if (typeof onQuestion === 'function' && q.acts.length) {
        const btns = document.createElement('span');
        btns.className = 'cc-requests__acts';
        const button = (key, labelKey, fn) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = `cc-btn cc-btn--quiet cc-requests__act cc-questions__act--${key}`;
          b.dataset.act = key;
          b.textContent = tr(labelKey);
          b.addEventListener('click', fn);
          btns.appendChild(b);
          return b;
        };
        const openAnswer = () => {
          if (li.querySelector('.cc-questions__field')) return;
          const field = document.createElement('span');
          field.className = 'cc-questions__field';
          const input = document.createElement('input');
          input.type = 'text';
          input.className = 'cc-questions__input';
          input.placeholder = tr('circle.contacts.questions.answer_hint');
          input.setAttribute('aria-label', tr('circle.contacts.questions.answer_hint'));
          const done = document.createElement('button');
          done.type = 'button';
          done.className = 'cc-btn cc-btn--primary cc-questions__done';
          done.textContent = tr('circle.contacts.questions.answer_done');
          const send = () => { const text = input.value.trim(); if (text) onQuestion(q.id, 'answer', text); };
          done.addEventListener('click', send);
          input.addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); });
          field.append(input, done);
          li.appendChild(field);
          input.focus();
        };
        for (const act of q.acts) {
          if (act === 'answer') button('answer', 'circle.contacts.questions.answer', openAnswer);
          else button(act, `circle.contacts.questions.${act}`, () => onQuestion(q.id, act, ''));
        }
        li.appendChild(btns);
      }
      ul.appendChild(li);
    }
    section.appendChild(ul);
    container.appendChild(section);
  }

  // Hidden contacts (L106) fold away at the bottom: the row stays, out of sight, until they write again or
  // the person shows them. A list of only hidden contacts is not empty — the fold says what is there.
  // the people this device blocks, and the one place a block is undone: a door at the foot of Contacten (an empty
  // roster has one too — someone blocked is not a contact)
  const blockedDoor = () => {
    if (typeof onBlocked !== 'function') return;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cc-settings__row cc-contacts__blocked';
    b.textContent = tr('circle.contacts.blocked');
    b.addEventListener('click', () => onBlocked());
    container.appendChild(b);
  };
  const { shown, hidden } = splitShownHidden(contacts);
  if (!contacts.length) {
    const empty = document.createElement('p');
    empty.className = 'cc-contacts__empty';
    empty.textContent = tr('circle.contacts.empty');
    container.appendChild(empty);
    blockedDoor();
    return container;
  }

  const rowFor = (c) => {
    const li = document.createElement('li');
    li.className = `cc-contacts__row${c.isBot ? ' cc-contacts__row--bot' : ''}`;
    li.dataset.contactId = c.contactId;
    if (!c.reachable) li.classList.add('is-offline');
    if (c.hidden) li.classList.add('is-hidden');
    // the help bot's row (shared `withHelpContact`): no pair roster behind it, so no face to fetch and no thread —
    // its tap opens the help circle, the host decides that through the shared `contactOpenTarget`
    if (c.synthetic) li.dataset.synthetic = 'true';

    // THE SHARED ROW (Circles and Contacts are one kind of list): the face or this person's own first letter (a bot
    // keeps its glyph: it is not a person and has no face), the name they say (never the key), the line under it
    // (`contactRowMeta`), the unread count (2026-09-21: "I have to check each contact all the time")
    const row = contactRowView(c, { unread }, tr);
    const { name } = paintListRow(li, row, {
      hooks: { face: 'cc-contacts__icon', body: 'cc-contacts__body', name: 'cc-contacts__name', line: 'cc-contacts__meta', unread: 'cc-contacts__unread' },
      paintFace: (slot) => paintFace(slot, c, { fallbackGlyph: c.isBot ? '🤖' : null, resolvePicture: typeof resolvePictureFor === 'function' && !c.synthetic ? resolvePictureFor(c) : null }),
      unreadLabel: tr('circle.contacts.unread', { count: row.unread }),
    });
    // TWO PEOPLE, ONE NAME: a contact is named by what THEY say on the pair roster, so one can take
    // another's name. Every row of a colliding set says which one it is — the handle, else the key's tail.
    if (c.lookalike) {
      const tell = document.createElement('span');
      tell.className = 'cc-contacts__lookalike';
      tell.textContent = c.lookalike;
      tell.title = tr('circle.contacts.lookalike_hint');
      name.appendChild(tell);
    }
    // …and a contact who RENAMED themselves says what they were, until you open the thread.
    if (c.wasName) {
      const was = document.createElement('div');
      was.className = 'cc-contacts__was';
      was.textContent = tr('circle.contacts.was_named', { name: c.wasName });
      name.after(was);
    }

    // the whole row opens the thread, as a circle's row opens the circle (one row: no separate Open button)
    li.tabIndex = 0;
    li.setAttribute('role', 'button');
    const fire = () => { if (typeof onOpen === 'function') onOpen(c.contactId); };
    li.addEventListener('click', fire);
    li.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fire(); } });
    return li;
  };

  const list = document.createElement('ul');
  list.className = 'cc-contacts__list';
  for (const c of shown) list.appendChild(rowFor(c));
  container.appendChild(list);

  if (hidden.length) {
    const fold = document.createElement('button');
    fold.type = 'button';
    fold.className = 'cc-contacts__fold';
    fold.textContent = tr('circle.contacts.hidden_fold', { count: hidden.length });
    fold.setAttribute('aria-expanded', 'false');
    const folded = document.createElement('ul');
    folded.className = 'cc-contacts__list cc-contacts__hidden';
    folded.hidden = true;
    for (const c of hidden) folded.appendChild(rowFor(c));
    fold.addEventListener('click', () => { folded.hidden = !folded.hidden; fold.setAttribute('aria-expanded', String(!folded.hidden)); });
    container.appendChild(fold);
    container.appendChild(folded);
  }
  blockedDoor();
  applyNameFilter(container, carried.query, { noneText });
  carried.restore();
  return container;
}
