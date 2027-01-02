/**
 * basis v2 — contact DM thread (web DOM renderer, feedback-extension).
 *
 * Pure render of a 1:1 conversation with a contact-bot: a header (with a back
 * link to the roster), the message list (user + bot bubbles, with optional
 * reply-buttons), and a composer. The host injects the message list + `t` +
 * handlers; the conversational transport (the contact-thread channel over
 * sa.peer) + the message state live in `circleApp.js`, so this stays unit-
 * testable under happy-dom. Mirrors the other `renderX(container, ctx)`
 * components.
 */

import { createComposerCommands } from '../../src/v2/composerCommands.js';
import { sectionsOf } from '../../src/v2/screenSections.js';
import { fileLineOf } from '../../src/v2/fileKind.js';   // a file's line: icon, name, kind word, size (both shells)
import { buildDeliveryChip } from './circleView.js';
import { translatorOr } from '../../src/locales/translatorOr.js';
import { returnedMarkerKey } from '../../src/v2/contactDelete.js';
import { heldNoteKey, heldNoteDismissable } from '../../src/v2/heldNote.js';
import { offeringTurnLine } from '../../src/v2/offeringAskTurn.js';
import { paintFace } from './faceView.js';
import { CONTACT_NKN_CHOICES, CONTACT_NKN_ASK } from '../../src/v2/contactNkn.js';
import { buildAttachControl } from './attachControl.js';

// Privacy-badge palette (§10c) — the discrete states map to Onderling status tokens (mirrors
// apps/basis/src/v2/theme.js). Colour AMPLIFIES the shape; quiet is a NEUTRAL slate outline (never green).
const PRIVACY_BADGE_STYLE = {
  quiet:   { fg: 'var(--ink-soft)', bg: 'transparent', border: 'var(--line)' }, // neutral outline
  sharing: { fg: 'var(--blue)', bg: 'var(--blue-bg)', border: 'var(--blue)' }, // soft-blue fill
  risk:    { fg: 'var(--danger)', bg: 'var(--amber-bg)', border: 'var(--danger)' }, // amber→red
};

// One-time <style> for the flip-to-risk pulse (a subtle emphasis, then settle — never a flashing nag).
let _privacyPulseInjected = false;
function _ensurePrivacyPulseKeyframes() {
  if (_privacyPulseInjected || typeof document === 'undefined' || !document.head) return;
  _privacyPulseInjected = true;
  const style = document.createElement('style');
  style.textContent = '@keyframes cc-privacy-pulse{0%{transform:scale(1)}30%{transform:scale(1.12)}60%{transform:scale(.97)}100%{transform:scale(1)}}.cc-cthread__privacy.is-pulse{animation:cc-privacy-pulse .9s ease-in-out 2}';
  document.head.appendChild(style);
}

export function renderContactThread(container, {
  name = '',
  // My own bubbles carry their delivery state, as a circle's do (the same ladder, map and chip — `buildDeliveryChip`):
  // `deliveryStateFor(messageId)` → a state or null; `deliveryReasonFor(messageId)` → why, when known; a tap on a
  // retryable chip calls `onRetryDelivery(messageId)`. All optional: absent, the bubble says nothing, as before.
  deliveryStateFor = null,
  deliveryReasonFor = null,
  deliveryRelayGaveUpFor = null,   // the relay's give-up (the map's `relayGaveUpOf`): a retry hint beside the rung
  onRetryDelivery = null,
  attachMenu = [],         // the contact-scoped "+" entries (attachEntriesFor({scope: 'contact'}))
  onAttachCommand = null,   // (entry) => dispatch it to this contact; absent → no "+"
  face = null,       // the contact's picture as the pair circle carries it (a sealed media ref) — null = the initial
  resolvePicture = null,   // opens it with the pair circle's media opener; absent → the initial
  messages = [],
  skills = [],
  busy = false,
  error = null,
  cannotWrite = false,     // a co-member no shared circle shows an address for: say so instead of sending (the send gate)
  t,
  onSend,
  onBack,
  onButtonTap,
  onDismissNote = null,   // (turn) => put away the remark on a question that could not go to the list
  onSkillTap,
  inputValue = '',   // pre-fill the composer (inline edit: ✏ a point → its text appears, editable)
  inputHint = '',    // optional placeholder override (e.g. "Editing point N")
  langValue = null,        // when set (+ onLangChange), render an NL/EN picker in the header (a bot thread's language)
  onLangChange = null,
  floor = null,            // the contact's pre-send floor, when declared: { label } — said once under the header
  privacy = null,          // per-circle privacy indicator (§10c): { level:'quiet'|'sharing'|'risk', icon, label, pulse? }
  onPrivacyTap = null,     // tap the badge → the surface's why/change affordance (surface.showPrivacy)
  sealed = null,           // what a direct message here is sealed to: { level, nameLabel, header: { label, explain } | null } (the shared contact seal mark); null = not read yet
  hidden = null,           // L106: is this contact hidden from Contacten? true/false paints Verbergen/Tonen; null = not a person (a bot) → no control
  onToggleHidden = null,   // (hidden: boolean) => void — the person's own act; a message from the contact does the same as `false`
  contactId = null,        // the thread's key, on the root as data-contact-id — what a probe reads to name the open thread
  onOpenLens = null,       // L125: () => void — "what does this contact see of you?"; a person's thread only (with `hidden`)
  onDelete = null,         // L114: () => void — delete this contact (the shell confirms first); a person's thread only
  self = null,             // who you are in this thread (`contactThreadSelf`: `{id, name}`); its avatar, top right, opens the lens
  deletedAt = null,        // L114: when this contact was deleted — a return after it says "verwijderd", not "verborgen"
  nkn = null,              // NKN for this person (`contactNknState`): the period, ended, and whether to ask; null = nothing to switch
  onSetNkn = null,         // (choice) => void — a period or 'off', through household.setNknChoice
  nknAskClosed = false,    // the person closed the question for this open ("Not now")
  onCloseNknAsk = null,
  onOpenPoints = null,     // "always" is set under the connection points
} = {}) {
  if (!container) return container;
  const tr = translatorOr(t, 'contactThread.js');
  container.innerHTML = '';
  container.className = 'cc-cthread';
  if (contactId) container.dataset.contactId = String(contactId);

  // ── header ────────────────────────────────────────────────────────────────
  const header = document.createElement('div');
  header.className = 'cc-cthread__header';
  const back = document.createElement('button');
  back.type = 'button';
  back.className = 'cc-cthread__back';
  back.textContent = tr('circle.contacts.back');
  back.addEventListener('click', () => { if (typeof onBack === 'function') onBack(); });
  header.appendChild(back);
  // The contact's face beside their name — the same slot Contacten and a roster row use, so the person you
  // opened is visibly the person you were looking at.
  const avatar = document.createElement('span');
  avatar.className = 'cc-cthread__face cc-contacts__icon';
  paintFace(avatar, { face, name }, { resolvePicture });
  header.appendChild(avatar);
  const title = document.createElement('h2');
  title.className = 'cc-cthread__title';
  title.textContent = tr('circle.contacts.thread_title', { name });
  header.appendChild(title);
  // Per-circle privacy INDICATOR (§10c) — a persistent, icon-first badge. Only rendered when the host passes
  // `privacy` (i.e. privacyState().applicable). SHAPE carries meaning, colour AMPLIFIES (never colour-alone):
  // quiet → 🛡 neutral outline (grey, NOT green), sharing → 🛡 filled soft-blue, risk → ⚠️ amber→red. The ⚠ is
  // EARNED (level==='risk'); tap → the why/change affordance. A one-time subtle pulse when the state flips to risk.
  if (privacy && (privacy.level === 'quiet' || privacy.level === 'sharing' || privacy.level === 'risk')) {
    const badge = document.createElement('button');
    badge.type = 'button';
    badge.className = `cc-cthread__privacy cc-cthread__privacy--${privacy.level}${privacy.pulse ? ' is-pulse' : ''}`;
    badge.dataset.level = privacy.level;
    const st = PRIVACY_BADGE_STYLE[privacy.level] || PRIVACY_BADGE_STYLE.quiet;
    Object.assign(badge.style, {
      color: st.fg, background: st.bg, border: `1px solid ${st.border}`, borderRadius: '999px',
      padding: '2px 10px', marginLeft: '8px', fontSize: '12px', fontWeight: '600', lineHeight: '1.4',
      cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px', whiteSpace: 'nowrap',
    });
    const label = privacy.label || privacy.level;
    badge.textContent = `${privacy.icon || (privacy.level === 'risk' ? '⚠️' : '🛡')} ${label}`;
    badge.setAttribute('aria-label', label);
    badge.title = label;
    badge.addEventListener('click', () => { if (typeof onPrivacyTap === 'function') onPrivacyTap(); });
    header.appendChild(badge);
    if (privacy.pulse) _ensurePrivacyPulseKeyframes();
  }
  // What a direct message here is sealed to (the shared `contactSealMark`; the host decides, this paints). Sealed to the
  // PERSON is the normal case and the header says nothing; a tap on the name gives it in words. Sealed to a DEVICE
  // only (or not read: the weaker case, so silence is never a guess), one plain line, its explanation behind a tap.
  // the level as a fact on the header in both cases (what a reader or a walk asks), painted or not
  if (sealed?.level) header.dataset.sealLevel = sealed.level;
  const sealNote = document.createElement('p');
  sealNote.className = 'cc-cthread__sealed-note';
  sealNote.hidden = true;
  const toggleNote = (text) => {
    const open = !sealNote.hidden && sealNote.dataset.text === text;
    sealNote.hidden = open;
    sealNote.dataset.text = text;
    sealNote.textContent = text;
  };
  if (sealed?.nameLabel) {
    title.classList.add('cc-cthread__title--tappable');
    title.tabIndex = 0;
    title.setAttribute('role', 'button');
    title.title = sealed.nameLabel;
    title.addEventListener('click', () => toggleNote(sealed.nameLabel));
    title.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleNote(sealed.nameLabel); } });
  }
  if (sealed?.header?.label) {
    const line = document.createElement('button');
    line.type = 'button';
    line.className = `cc-btn cc-btn--ghost cc-cthread__sealed cc-cthread__sealed--${sealed.level}`;   // a text button of the family
    line.dataset.level = sealed.level;
    line.textContent = `${sealed.header.label} \u203A`;
    line.setAttribute('aria-label', sealed.header.label);
    line.addEventListener('click', () => toggleNote(sealed.header.explain ?? sealed.header.label));
    header.appendChild(line);
  }
  // language picker (feedback thread): the participant chooses the BOT's language; the whole thread re-renders.
  if ((langValue === 'nl' || langValue === 'en') && typeof onLangChange === 'function') {
    const toggle = document.createElement('div');
    toggle.className = 'cc-cthread__lang';
    for (const lg of ['nl', 'en']) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `cc-cthread__lang-btn${langValue === lg ? ' is-active' : ''}`;
      b.textContent = lg.toUpperCase();
      b.dataset.lang = lg;
      b.addEventListener('click', () => onLangChange(lg));
      toggle.appendChild(b);
    }
    header.appendChild(toggle);
  }
  // THE HEADER HOLDS ONE ROW (Frits, the UX sitting: "I do like the dot menu"): who you are in this thread, top right
  // (its tap opens the lens: which persona this contact knows, and how much), and a ⋯ with the two acts on the contact.
  // A person's thread only: a bot has no pair roster to say a release on, and is removed, not hidden.
  const acts = document.createElement('div');
  acts.className = 'cc-cthread__acts';
  if (typeof hidden === 'boolean' && typeof onOpenLens === 'function') {
    const me = document.createElement('button');
    me.type = 'button';
    me.className = 'cc-cthread__self cc-contacts__icon';
    const label = tr('circle.contacts.self_here', { name: self?.name ?? tr('circle.switcher.you') });
    me.setAttribute('aria-label', label);
    me.title = label;
    paintFace(me, { face: self?.face ?? null, name: self?.name ?? tr('circle.switcher.you') }, { resolvePicture });
    me.addEventListener('click', () => onOpenLens());
    acts.appendChild(me);
  }
  const menuItems = [];
  // HIDE / SHOW (L106, Frits 2026-09-19): the person takes this contact out of their sight, or back. The row stays
  // (their circles, this thread and the pair roster untouched) and a message from them brings them back; the note
  // beside the control says exactly that, so nobody hides someone expecting silence (that is Blokkeren).
  if (typeof hidden === 'boolean' && typeof onToggleHidden === 'function') {
    const hide = document.createElement('button');
    hide.type = 'button';
    hide.className = 'cc-cthread__hide';
    hide.dataset.hidden = String(hidden);
    hide.textContent = tr(hidden ? 'circle.contacts.unhide' : 'circle.contacts.hide');
    // what hiding is and is not, said when the person taps Hide, as what that tap will do (never standing text: read
    // cold it sounded like a statement about this contact); showing again needs no explanation (phone twin: an Alert)
    hide.addEventListener('click', () => {
      if (!hidden && typeof globalThis.confirm === 'function' && !globalThis.confirm(tr('circle.contacts.hide_note'))) return;
      onToggleHidden(!hidden);
    });
    menuItems.push(hide);
  }
  // NKN FOR THIS PERSON (contactNkn.js): a period, off, or always; only when their card names an NKN address
  if (nkn && typeof onSetNkn === 'function') {
    const wrap = document.createElement('label');
    wrap.className = 'cc-cthread__nkn';
    wrap.append(document.createTextNode(`${tr('circle.nkn.contact_label')} `));
    const pick = document.createElement('select');
    pick.className = 'cc-cthread__nkn-pick';
    for (const choice of CONTACT_NKN_CHOICES) {
      const o = document.createElement('option');
      o.value = choice;
      o.textContent = tr(`circle.nkn.choice_${choice}`);
      pick.appendChild(o);
    }
    pick.value = nkn.choice;
    pick.addEventListener('change', () => onSetNkn(pick.value));
    wrap.appendChild(pick);
    menuItems.push(wrap);
  }
  // DELETE (L114): hide + leave the pair circle, a relationship act. The shell asks first (the confirm is the undo).
  if (typeof hidden === 'boolean' && typeof onDelete === 'function') {
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'cc-btn cc-btn--danger cc-cthread__delete';
    del.textContent = tr('circle.contacts.delete');
    del.addEventListener('click', () => onDelete());
    menuItems.push(del);
  }
  if (menuItems.length) {
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'cc-cthread__more';
    more.textContent = '⋯';
    more.setAttribute('aria-label', tr('circle.contacts.more'));
    more.setAttribute('aria-expanded', 'false');
    const menu = document.createElement('div');
    menu.className = 'cc-cthread__menu';
    menu.hidden = true;
    for (const item of menuItems) menu.appendChild(item);
    more.addEventListener('click', () => { menu.hidden = !menu.hidden; more.setAttribute('aria-expanded', String(!menu.hidden)); });
    acts.appendChild(more);
    acts.appendChild(menu);
  }
  if (acts.childElementCount) header.appendChild(acts);
  container.appendChild(header);
  container.appendChild(sealNote);
  // The pre-send floor, said where the participant reads before typing: personal details are removed on
  // this device before a message leaves it. Only for a contact that declared it.
  if (floor && floor.label) {
    const note = document.createElement('div');
    note.className = 'cc-cthread__floor';
    note.textContent = `🛡 ${floor.label}`;
    container.appendChild(note);
  }
  // NKN FOR THIS PERSON, said under the header: the question when their card names NKN only and it is off for them (an
  // hour, a day, a week; always lives under the connection points), else a period that ran out, said as ended
  if (nkn && typeof onSetNkn === 'function' && nkn.ask && !nknAskClosed) {
    const box = document.createElement('div');
    box.className = 'cc-cthread__nkn-ask';
    const q = document.createElement('p');
    q.textContent = tr('circle.nkn.ask');
    box.appendChild(q);
    for (const choice of CONTACT_NKN_ASK) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'cc-btn';
      b.dataset.nkn = choice;
      b.textContent = tr(`circle.nkn.choice_${choice}`);
      b.addEventListener('click', () => onSetNkn(choice));
      box.appendChild(b);
    }
    if (typeof onOpenPoints === 'function') {
      const always = document.createElement('button');
      always.type = 'button';
      always.className = 'cc-btn cc-btn--quiet';
      always.textContent = tr('circle.nkn.ask_always');
      always.addEventListener('click', () => onOpenPoints());
      box.appendChild(always);
    }
    if (typeof onCloseNknAsk === 'function') {
      const later = document.createElement('button');
      later.type = 'button';
      later.className = 'cc-btn cc-btn--quiet';
      later.textContent = tr('circle.nkn.ask_not_now');
      later.addEventListener('click', () => onCloseNknAsk());
      box.appendChild(later);
    }
    container.appendChild(box);
  } else if (nkn?.ended) {
    const note = document.createElement('div');
    note.className = 'cc-cthread__floor';
    note.textContent = tr('circle.nkn.contact_ended');
    container.appendChild(note);
  }

  // ── messages ──────────────────────────────────────────────────────────────
  const log = document.createElement('div');
  log.className = 'cc-cthread__log';
  for (const m of messages) {
    // The turn that brought a hidden contact back carries the mark (`returned`, decided where it first landed
    // and stored with the turn): a SYSTEM line above its bubble — "Je had dit contact verborgen." — so the person
    // understands why someone they removed is back in their list. Neither side's bubble.
    const markerKey = returnedMarkerKey(m, deletedAt);
    if (markerKey) {
      const sys = document.createElement('div');
      sys.className = 'cc-cthread__system';
      sys.textContent = tr(markerKey);
      log.appendChild(sys);
    }
    // A turn the door held after a refusal says what it could not keep (the text cut, a file left off): one plain line
    // on that turn, so the person does not take it for the whole message. web≡mobile with ContactThreadScreen.
    const heldKey = heldNoteKey(m.held);
    if (heldKey) {
      const note = document.createElement('div');
      note.className = 'cc-cthread__system cc-cthread__held';
      note.textContent = tr(heldKey);
      if (typeof onDismissNote === 'function' && m.messageId && heldNoteDismissable(m.held)) {
        const away = document.createElement('button');
        away.type = 'button';
        away.className = 'cc-btn cc-btn--quiet cc-cthread__held-dismiss';
        away.textContent = tr('circle.contacts.held.dismiss');
        away.addEventListener('click', () => onDismissNote(m));
        note.append(' ', away);
      }
      log.appendChild(note);
    }
    const row = document.createElement('div');
    const side = m.origin === 'user' ? 'user' : 'bot';
    row.className = `cc-cthread__msg cc-cthread__msg--${side}`;
    if (m.pending) row.classList.add('is-pending');
    const bubble = document.createElement('div');
    bubble.className = 'cc-cthread__bubble';
    bubble.textContent = m.text ?? '';
    // A turn that answers a NOTICEBOARD POST says so — a reply lands here from a person the reader
    // may have never spoken to, and without the marker it reads as a message out of nowhere.
    if (m.replyTo) {
      const ref = document.createElement('div');
      ref.className = 'cc-cthread__reply-ref';
      ref.textContent = tr('circle.contacts.reply_to_post');
      bubble.prepend(ref);
    }
    // a question about something offered, or the answer to one, says so above its words (shared `offeringTurnLine`)
    const about = offeringTurnLine(m);
    if (about) {
      const ref = document.createElement('div');
      ref.className = 'cc-cthread__reply-ref cc-cthread__offering-ref';
      ref.textContent = tr(about.key, about.params);
      bubble.prepend(ref);
    }
    // A received peer-wire FILE rides the turn ({id, name, mime, size, dataB64} — the thread is its
    // durable home). An image shows itself; everything gets its name, size and a native download —
    // a data: href needs no store round-trip because the bytes ARE here.
    if (m.file && typeof m.file === 'object') {
      bubble.classList.add('cc-cthread__bubble--file');
      const f = m.file;
      // the bubble's DECLARED sections (`screenSections.js`), in order, each by its id
      const PAINT = {
        'file-preview': () => {
          if (!(typeof f.mime === 'string' && f.mime.startsWith('image/') && f.dataB64)) return null;
          const img = document.createElement('img');
          img.className = 'cc-cthread__file-preview';
          img.src = `data:${f.mime};base64,${f.dataB64}`;
          img.alt = f.name ?? '';
          return img;
        },
        'file-meta': () => {
          const meta = document.createElement('div');
          meta.className = 'cc-cthread__file-meta';
          // the circle's file line in words (the kind word), with a real size: fileLineOf, as the phone paints it
          const line = fileLineOf(f);
          meta.textContent = [`${line.icon} ${line.name || tr(line.kindKey)}`, line.name ? tr(line.kindKey) : '', line.size].filter(Boolean).join(' · ');
          return meta;
        },
        'file-save': () => {
          if (!f.dataB64) return null;
          const dl = document.createElement('a');
          dl.className = 'cc-cthread__file-download';
          dl.href = `data:${f.mime ?? 'application/octet-stream'};base64,${f.dataB64}`;
          dl.download = f.name ?? 'file';
          dl.textContent = tr('circle.fileShare.download');
          return dl;
        },
      };
      for (const d of sectionsOf('fileBubble')) {
        const el = PAINT[d.id]?.();
        if (el) { el.dataset.section = d.id; bubble.appendChild(el); }
      }
    }
    // My own turn's delivery state: the state lives on the shared map under the id the turn was sent with, and the chip
    // repaints in place when it moves (`paintDeliveryChip`, keyed by `data-row-id`), so a tap on a bubble's words is
    // never lost to a whole-thread redraw. A turn with no id (an older live push) carries none.
    if (side === 'user' && m.messageId && typeof deliveryStateFor === 'function') {
      bubble.dataset.rowId = m.messageId;
      const meta = document.createElement('div');
      meta.className = 'cc-cthread__meta';
      const chip = buildDeliveryChip(deliveryStateFor(m.messageId), {
        tr, rowId: m.messageId, onRetryDelivery,
        reason: typeof deliveryReasonFor === 'function' ? deliveryReasonFor(m.messageId) : null,
        relayGaveUp: typeof deliveryRelayGaveUpFor === 'function' ? deliveryRelayGaveUpFor(m.messageId) : null,
      });
      if (chip) meta.appendChild(chip);
      bubble.appendChild(meta);
    }
    row.appendChild(bubble);
    if (Array.isArray(m.buttons) && m.buttons.length) {
      const btnRow = document.createElement('div');
      btnRow.className = 'cc-cthread__buttons';
      for (const b of m.buttons) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'cc-cthread__btn';
        btn.dataset.buttonId = b.id ?? '';
        btn.textContent = b.label ?? b.id ?? '';
        btn.addEventListener('click', (ev) => { if (typeof onButtonTap === 'function') onButtonTap(b, m, ev); });
        btnRow.appendChild(btn);
      }
      row.appendChild(btnRow);
    }
    log.appendChild(row);
  }
  if (busy) {
    const pend = document.createElement('div');
    pend.className = 'cc-cthread__sending';
    pend.textContent = tr('circle.contacts.sending');
    log.appendChild(pend);
  }
  container.appendChild(log);

  if (cannotWrite) {
    const why = document.createElement('div');
    why.className = 'cc-cthread__error';
    why.dataset.reason = 'write-needs-card';
    why.textContent = tr('circle.contacts.write_needs_card', { name });
    container.appendChild(why);
  }
  if (error) {
    const err = document.createElement('div');
    err.className = 'cc-cthread__error';
    err.textContent = tr('circle.contacts.send_failed', { name });
    container.appendChild(err);
  }

  // ── skill quick-actions — the bot's exposed skills as chips ──────
  if (Array.isArray(skills) && skills.length) {
    const skillRow = document.createElement('div');
    skillRow.className = 'cc-cthread__skills';
    for (const sk of skills) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'cc-cthread__skill';
      chip.dataset.skillId = sk.id;
      chip.textContent = `/${sk.id}`;
      if (sk.description) chip.title = sk.description;
      chip.addEventListener('click', () => { if (typeof onSkillTap === 'function') onSkillTap(sk); });
      skillRow.appendChild(chip);
    }
    container.appendChild(skillRow);
  }

  // ── composer ──────────────────────────────────────────────────────────────
  // The typed door. This thread already knew what the peer exposes (`skills`, the chips above) and had
  // no way to TYPE any of it — a `/` line went out as chat. Mobile had a hand-written parser for the
  // same thing; both now read the one seam, so "what can I do here" has one answer per context and one
  // implementation. A bot is a contact, so this is also how a person asks a bot what it offers.
  const commands = createComposerCommands({ kind: 'contact', skills });
  const composer = document.createElement('form');
  composer.className = 'cc-cthread__composer';
  // THE SAME "+" AS A CIRCLE'S COMPOSER (Frits: one attach affordance everywhere). The entries are the projector's, for a
  // contact thread (`attachEntriesFor({scope: 'contact'})`); the host dispatches the picked one to THIS contact. A walk
  // found no way to send a file to a contact here but the `/send-file` slash.
  const attach = buildAttachControl({
    attachMenu, onAttachCommand, cls: (s) => `cc-cthread__${s}`, tr, menuLabelKey: 'circle.view.attach', title: tr('circle.view.attach_title', { name }),
  });
  if (attach) composer.appendChild(attach);
  const suggestEl = document.createElement('ul');
  suggestEl.className = 'cc-cthread__suggest';
  suggestEl.hidden = true;
  const input = document.createElement('input');
  input.setAttribute('autocapitalize', 'none');   // a phone's browser: what was typed stays as typed
  input.type = 'text';
  input.className = 'cc-cthread__input';
  input.placeholder = inputHint || tr('circle.contacts.composer', { name });
  if (inputValue) { input.value = inputValue; }
  const paintSuggest = () => {
    const rows = commands.suggest(input.value);
    suggestEl.replaceChildren();
    for (const row of rows) {
      const li = document.createElement('li');
      li.className = 'cc-cthread__suggest-item';
      li.dataset.opId = row.opId;
      const cmd = document.createElement('span');
      cmd.className = 'cc-cthread__suggest-cmd';
      cmd.textContent = row.command;
      li.appendChild(cmd);
      if (row.hint) {
        const hint = document.createElement('span');
        hint.className = 'cc-cthread__suggest-hint';
        hint.textContent = row.hint;
        li.appendChild(hint);
      }
      // Fill the command plus a space, the way the circle composer does — then keep typing arguments.
      // `mousedown`, not `click`: the input blurs first otherwise and the list is gone before the tap.
      li.addEventListener('mousedown', (e) => {
        e.preventDefault();
        input.value = `${row.command} `;
        paintSuggest();
        input.focus();
      });
      suggestEl.appendChild(li);
    }
    suggestEl.hidden = rows.length === 0;
  };
  input.addEventListener('input', paintSuggest);
  container.appendChild(suggestEl);
  composer.appendChild(input);
  const sendBtn = document.createElement('button');
  sendBtn.type = 'submit';
  sendBtn.className = 'cc-cthread__send';
  sendBtn.textContent = tr('circle.contacts.send');
  composer.appendChild(sendBtn);
  composer.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    suggestEl.hidden = true;
    // A command this peer offers runs; anything else — including a `/` line they do not expose — is an
    // ordinary turn, because in a conversation a slash is sometimes just a slash.
    const cmd = commands.parse(text);
    if (cmd && typeof onSkillTap === 'function') { onSkillTap({ id: cmd.opId }, cmd.rest); return; }
    if (typeof onSend === 'function') onSend(text);
  });
  // No connection point: the bubble itself says the message waits (its held state, above), so the composer no longer
  // carries a line for it — one place that says one thing about one message.
  container.appendChild(composer);

  return container;
}

