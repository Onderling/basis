/**
 * basis v2 — circle noticeboard / noticeboard (web DOM renderer, S1 #1).
 *
 * The circle noticeboard surface inside a circle's NOTICEBOARD tab: a post composer
 * (ask / offer / lend + text) and the open-post list with per-row actions. Pure
 * render — the host (`circleApp.js`) fetches `listOpen`, computes `mine`, and
 * dispatches the pinboard ops (`postRequest` / `respondToItem` / `cancelRequest` /
 * `reportPost` / `markReturned`) behind `onPost` / `onAction`. Mirrors the other
 * `renderX(container, ctx)` components so it's happy-dom-testable.
 *
 * Scope note (S1): basis runs ONE shared pinboard agent today (`cc-default-circle`),
 * so this shows the shared circle's posts; per-circle scoping arrives with the pod
 * foundation (REMAINING-WORK §4 E2 / S4).
 */

import { notForMeChoices } from '../../src/v2/matchDeclines.js';   // what "not for me" can be said to under a match
import { embedChipsOf, embedTypeLabelKey, shortRef, screenForEmbedType } from '../../src/v2/embedChips.js';
import { buildAttachControl } from './attachControl.js';
import { translatorOr } from '../../src/locales/translatorOr.js';
import { paintItemLine } from './itemDeliveryLine.js';
import { NOTICEBOARD_INTENTS } from '../../src/v2/circlePinboardScope.js';
import { renderOfferingMatches } from './circleOfferingMatches.js';
import { labelChips, toggleLabel, postLabelArgs } from '../../src/v2/labelProposal.js';   // the chips under the text: proposed labels, off until tapped
import { closeRemovedButton } from './closeRemovedButton.js';

const INTENTS = NOTICEBOARD_INTENTS;

export function renderCircleNoticeboard(container, {
  posts = [],
  deliveryOf = null,        // (post) => the line under a post written here that has not left this device, or null
  t,
  busy = false,
  intent = 'ask',
  onPost,
  // the words the host kept (a refused post leaves them in the field) and how typing tells the host (sendKeepingWords)
  draft = '',
  onDraft,
  // the labels the person tapped on, kept by the host across repaints like the words, and how a tap tells it
  labelsOn: labelsKept = [],
  onLabels = null,
  onAction,
  onSendAsk = null,         // (post, match, text) => the outcome line: Ask under a match sends a question (null: it opens the thread)
  askStateOf = null,        // (post, match) => that button's state, kept by the host across repaints
  // after a few "not for me" on one label: the offer to show that driver's matches quietly ({word}), or null
  quietOffer = null,
  onIntent,
  attachment = null,        // the pending image attachment ({thumbnail, name}) or null
  onAttach,                 // (file) => void — host encodes + sets the pending attachment (the FILE entry's media pipeline)
  // (J4) — the ATTACHMENT projector's menu. `attachMenu` is
  // `renderAttachments(basisManifest).attachMenu` (host-computed); the composer's
  // "+" renders it. `attachFileOpId` names the entry that routes through the media
  // pipeline above; `onAttachCommand(entry)` dispatches every other entry (host →
  // callSkill/dispatchReady, params gathered via the form machinery).
  attachMenu = [],
  // a circle an admin removed this person from: this note (and the close) stand where the composer would
  readOnlyNote = null,
  onCloseRemoved = null,
  attachFileOpId = 'embed-file',
  onAttachCommand,
  onClearAttach,            // () => void
  onViewAttachment,         // ({post, att}) => void — open the full image
  onEmbedOpen,              // ({type, ref, screen}) => void — tap a "See also" chip to open the item
} = {}) {
  if (!container) return container;
  const tr = translatorOr(t, 'circleNoticeboard.js');
  container.innerHTML = '';
  container.className = 'cc-noticeboard';

  // ── composer ────────────────────────────────────────────────────────────
  const composer = document.createElement('form');
  composer.className = 'cc-noticeboard__composer';

  const pills = document.createElement('div');
  pills.className = 'cc-noticeboard__intents';
  for (const it of INTENTS) {
    const pill = document.createElement('button');
    pill.type = 'button';
    pill.className = `cc-noticeboard__intent${it === intent ? ' is-active' : ''}`;
    pill.dataset.intent = it;
    pill.textContent = tr(`circle.noticeboard.intent.${it}`);
    pill.addEventListener('click', () => { if (typeof onIntent === 'function') onIntent(it); });
    pills.appendChild(pill);
  }
  composer.appendChild(pills);

  const row = document.createElement('div');
  row.className = 'cc-noticeboard__composer-row';
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'cc-noticeboard__input';
  input.placeholder = tr(`circle.noticeboard.placeholder.${intent}`);
  input.value = typeof draft === 'string' ? draft : '';
  if (typeof onDraft === 'function') input.addEventListener('input', () => onDraft(input.value));
  row.appendChild(input);
  // (J4) — the projector-driven "+" attach affordance (replaces the hand-coded
  // 📎). The FILE entry still routes through the media pipeline (onAttach); the
  // menu comes from the manifest via renderAttachments. Absent when nothing is
  // usable — a sealed-only p0/p1 circle (no onAttach) with no menu shows none.
  const attachControl = buildAttachControl({
    attachMenu, attachFileOpId, onAttach, onAttachCommand,
    cls: (s) => `cc-noticeboard__${s}`,
    tr, menuLabelKey: 'circle.noticeboard.attach',
  });
  if (attachControl) row.appendChild(attachControl);
  const post = document.createElement('button');
  post.type = 'submit';
  post.className = 'cc-noticeboard__post';
  post.textContent = tr('circle.noticeboard.post');
  row.appendChild(post);
  composer.appendChild(row);

  // the proposed labels as chips (the shared `labelChips`): off until tapped; the post carries the ones switched on
  let labelsOn = Array.isArray(labelsKept) ? labelsKept : [];
  const labelRow = document.createElement('div');
  labelRow.className = 'cc-noticeboard__labels';
  const paintLabels = () => {
    const { chips, costKey } = labelChips({ text: input.value, on: labelsOn });
    labelRow.replaceChildren();
    if (chips.length) {
      const title = document.createElement('span');
      title.className = 'cc-noticeboard__labels-title';
      title.textContent = tr('circle.labels.title');
      labelRow.appendChild(title);
    }
    for (const c of chips) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = `cc-btn cc-btn--quiet cc-noticeboard__label${c.on ? '' : ' cc-noticeboard__label--off'}`;
      chip.textContent = c.label;
      chip.setAttribute('aria-pressed', String(c.on));
      chip.setAttribute('aria-label', tr(c.on ? 'circle.labels.chip_on' : 'circle.labels.chip_off', { label: c.label }));
      chip.addEventListener('click', () => { labelsOn = toggleLabel(labelsOn, c.label); onLabels?.(labelsOn); paintLabels(); });
      labelRow.appendChild(chip);
    }
    if (costKey) {
      const cost = document.createElement('span');
      cost.className = 'cc-noticeboard__labels-cost';
      cost.textContent = tr(costKey);
      labelRow.appendChild(cost);
    }
  };
  input.addEventListener('input', paintLabels);
  paintLabels();
  composer.appendChild(labelRow);

  // pending-attachment preview (thumbnail + remove).
  if (attachment && attachment.thumbnail) {
    const preview = document.createElement('div');
    preview.className = 'cc-noticeboard__attach-preview';
    const img = document.createElement('img');
    img.className = 'cc-noticeboard__attach-thumb';
    img.src = attachment.thumbnail;
    img.alt = attachment.name || tr('circle.noticeboard.attach');
    preview.appendChild(img);
    if (typeof onClearAttach === 'function') {
      const rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'cc-noticeboard__attach-remove';
      rm.textContent = '✕';
      rm.setAttribute('aria-label', tr('circle.noticeboard.attach_remove'));
      rm.addEventListener('click', () => onClearAttach());
      preview.appendChild(rm);
    }
    composer.appendChild(preview);
  }

  // S3 #4 — a lend post can carry a return-by date (drives the notifier reminder).
  let due = null;
  if (intent === 'lend') {
    const dueRow = document.createElement('label');
    dueRow.className = 'cc-noticeboard__due';
    const dueLabel = document.createElement('span');
    dueLabel.textContent = tr('circle.noticeboard.due');
    due = document.createElement('input');
    due.type = 'date';
    due.className = 'cc-noticeboard__due-input';
    dueRow.appendChild(dueLabel);
    dueRow.appendChild(due);
    composer.appendChild(dueRow);
  }

  composer.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text && !attachment) return;   // an image-only post is valid
    // the field is NOT emptied here: the host clears it once the post landed (sendKeepingWords)
    const dueAt = due?.value ? Date.parse(due.value) : undefined;
    if (typeof onPost === 'function') onPost({ intent, text, ...(Number.isFinite(dueAt) ? { dueAt } : {}), ...postLabelArgs({ text, on: labelsOn }) });
  });
  if (readOnlyNote) {
    const note = document.createElement('div');
    note.className = 'circle-view__composer-disabled';
    note.setAttribute('role', 'note');
    note.textContent = readOnlyNote;
    if (typeof onCloseRemoved === 'function') note.appendChild(closeRemovedButton(tr, onCloseRemoved));
    container.appendChild(note);
  } else {
    container.appendChild(composer);
  }

  if (busy) {
    const b = document.createElement('div');
    b.className = 'cc-noticeboard__busy';
    b.textContent = tr('circle.noticeboard.posting');
    container.appendChild(b);
  }

  // ── post list ───────────────────────────────────────────────────────────
  if (!posts.length) {
    const empty = document.createElement('div');
    empty.className = 'cc-noticeboard__empty';
    empty.textContent = tr('circle.noticeboard.empty');
    container.appendChild(empty);
    return container;
  }

  // the offer after a few "not for me" on one label: show that driver's matches quietly in this circle
  if (quietOffer?.word && typeof onAction === 'function') {
    const offer = document.createElement('div');
    offer.className = 'cc-noticeboard__quiet-offer';
    const said = document.createElement('span');
    said.textContent = tr('circle.match.quiet_offer', { label: quietOffer.word });
    offer.appendChild(said);
    for (const [key, accept] of [['quiet_offer_yes', true], ['quiet_offer_no', false]]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.accept = String(accept);
      b.className = accept ? 'cc-btn cc-btn--primary' : 'cc-btn cc-btn--quiet';
      b.textContent = tr(`circle.match.${key}`);
      b.addEventListener('click', () => onAction({ action: 'quietOffer', accept }));
      offer.appendChild(b);
    }
    container.appendChild(offer);
  }

  const list = document.createElement('ul');
  list.className = 'cc-noticeboard__list';
  for (const p of posts) {
    const li = document.createElement('li');
    li.className = `cc-noticeboard__post-row cc-noticeboard__post-row--${p.type || 'ask'}`;
    li.dataset.postId = p.id;

    const badge = document.createElement('span');
    badge.className = `cc-noticeboard__badge cc-noticeboard__badge--${p.type || 'ask'}`;
    badge.textContent = tr(`circle.noticeboard.intent.${p.type || 'ask'}`);
    li.appendChild(badge);

    const text = document.createElement('div');
    text.className = 'cc-noticeboard__text';
    text.textContent = p.text ?? p.label ?? '';
    li.appendChild(text);

    // embeds[] — cross-object references this post carries (a task / event /
    // other post). Surfaced as "See also" chips; the embed's own label, else a
    // shortened ref. (Resolving the ref to a live card is a follow-up.)
    const embeds = embedChipsOf(p);
    if (embeds.length) {
      const wrap = document.createElement('div');
      wrap.className = 'cc-noticeboard__embeds';
      const heading = document.createElement('span');
      heading.className = 'cc-noticeboard__embeds-label';
      heading.textContent = tr('circle.embed.see_also');
      wrap.appendChild(heading);
      for (const e of embeds) {
        const screen = screenForEmbedType(e.type);
        const tappable = !!(screen && !e.locked && typeof onEmbedOpen === 'function');
        const chip = document.createElement(tappable ? 'button' : 'span');
        if (tappable) chip.type = 'button';
        chip.className = `cc-noticeboard__embed cc-noticeboard__embed--${e.type}${tappable ? ' cc-noticeboard__embed--tappable' : ''}`;
        chip.dataset.ref = e.ref;
        const typeKey = embedTypeLabelKey(e.type);
        const typeLabel = tr(typeKey);
        const typeText = (typeLabel && typeLabel !== typeKey) ? typeLabel : e.type;
        chip.textContent = `${e.icon} ${typeText}: ${e.label ?? shortRef(e.ref)}`;
        if (tappable) chip.addEventListener('click', () => onEmbedOpen({ type: e.type, ref: e.ref, screen }));
        wrap.appendChild(chip);
      }
      li.appendChild(wrap);
    }

    // inline image attachments: render the thumbnail; tap opens the full image.
    const atts = Array.isArray(p.attachments) ? p.attachments : [];
    if (atts.length) {
      const gallery = document.createElement('div');
      gallery.className = 'cc-noticeboard__attachments';
      for (const att of atts) {
        if (!att?.thumbnail) continue;
        const img = document.createElement('img');
        img.className = 'cc-noticeboard__att';
        img.src = att.thumbnail;
        img.alt = tr('circle.noticeboard.attach');
        img.loading = 'lazy';
        if (att.width && att.height) img.style.aspectRatio = `${att.width} / ${att.height}`;
        if (typeof onViewAttachment === 'function') {
          img.style.cursor = 'zoom-in';
          img.addEventListener('click', () => onViewAttachment({ post: p, att }));
        }
        gallery.appendChild(img);
      }
      if (gallery.childNodes.length) li.appendChild(gallery);
    }

    // a model's answer about this post that could not be used was dropped: said here, worded by the shared matcher
    if (p.judgeNote) {
      const note = document.createElement('div');
      note.className = 'cc-noticeboard__judge-note';
      note.textContent = p.judgeNote;
      li.appendChild(note);
    }
    // Drivers #5 (b) — a resonance badge when this post matches MY private drivers (matched on-device).
    // The existing "respond" chip below IS the anonymous reach-out (respondToItem → @handle DM).
    if (p.resonance?.reason) {
      const badge = document.createElement('div');
      badge.className = 'cc-noticeboard__resonance';
      badge.textContent = `✨ ${tr('circle.noticeboard.resonates', { reason: p.resonance.reason })}`;
      li.appendChild(badge);
      // "NOT FOR ME" under the match: this post only, or stop matching on a label it rests on. Kept on this device.
      const choice = notForMeChoices(p);
      if (choice && typeof onAction === 'function') {
        const row = document.createElement('div');
        row.className = 'cc-noticeboard__notforme';
        const open = document.createElement('button');
        open.type = 'button';
        open.className = 'cc-btn cc-btn--ghost cc-noticeboard__notforme-open';
        open.textContent = tr('circle.match.not_for_me');
        open.addEventListener('click', () => {
          if (row.querySelector('.cc-noticeboard__notforme-choices')) return;
          const choices = document.createElement('span');
          choices.className = 'cc-noticeboard__notforme-choices';
          const add = (label, word) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'cc-btn cc-btn--quiet cc-noticeboard__notforme-choice';
            b.textContent = label;
            if (word) b.dataset.word = word;
            b.addEventListener('click', () => onAction({ action: 'notForMe', post: p, word }));
            choices.appendChild(b);
          };
          add(tr('circle.match.not_this_post'), null);
          for (const word of choice.words) add(tr('circle.match.stop_label', { label: word }), word);
          row.appendChild(choices);
        });
        row.appendChild(open);
        li.appendChild(row);
      }
    }

    const meta = document.createElement('div');
    meta.className = 'cc-noticeboard__meta';
    meta.textContent = [p.addedByLabel || p.addedBy, p.when].filter(Boolean).join(' · ');
    li.appendChild(meta);

    const actions = document.createElement('div');
    actions.className = 'cc-noticeboard__actions';
    const chip = (action, labelKey, extraClass = '', { vars = undefined, responder = undefined } = {}) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `cc-noticeboard__chip${extraClass}`;
      b.dataset.action = action;
      b.textContent = tr(labelKey, vars);
      b.addEventListener('click', () => { if (typeof onAction === 'function') onAction({ action, post: p, ...(responder ? { responder } : {}) }); });
      actions.appendChild(b);
    };
    // the people who answered MY request: accept one of them (`acceptResponder`)
    for (const r of (Array.isArray(p.responders) ? p.responders : [])) chip('accept', 'circle.noticeboard.action.accept', '', { vars: { name: r.label ?? tr(r.labelKey) }, responder: r.webid });
    if (!p.mine) chip('respond', 'circle.noticeboard.action.respond');
    if (p.type === 'lend' && p.mine) chip('assign', 'circle.noticeboard.action.assign');
    if (p.type === 'lend' && p.mine) chip('markReturned', 'circle.noticeboard.action.returned');
    if (p.mine) chip('cancel', 'circle.noticeboard.action.cancel');
    if (!p.mine) chip('report', 'circle.noticeboard.action.report', ' cc-noticeboard__chip--muted');
    if (!p.mine) chip('mute', 'circle.noticeboard.action.mute', ' cc-noticeboard__chip--muted');
    li.appendChild(actions);

    // who in this circle offers what I asked (`askMatchChoices`, on my own open ask only): Ask sends them a question,
    // Skip hides the match on this device
    if (p.mine && Array.isArray(p.matches) && p.matches.length) {
      const box = document.createElement('div');
      box.className = 'cc-noticeboard__matches';
      renderOfferingMatches(box, {
        matches: p.matches.map((m) => ({ id: m.webid, label: m.label, offering: m.offering, source: 'human', away: m.away === true })),
        t,
        onAsk:  (row) => { if (typeof onAction === 'function') onAction({ action: 'askMatch', post: p, match: row.id }); },
        ...(typeof onSendAsk === 'function' ? {
          onSendAsk: (row, text) => onSendAsk(p, p.matches.find((m) => m.webid === row.id), text),
          askStateOf: (row) => askStateOf(p, p.matches.find((m) => m.webid === row.id)),
        } : {}),
        onSkip: (row) => { if (typeof onAction === 'function') onAction({ action: 'skipMatch', post: p, match: row.id }); },
      });
      li.appendChild(box);
    }

    // a post written here that has not left this device says so (shared: followItemDelivery)
    paintItemLine(li, p, deliveryOf, tr);
    list.appendChild(li);
  }
  container.appendChild(list);
  return container;
}
