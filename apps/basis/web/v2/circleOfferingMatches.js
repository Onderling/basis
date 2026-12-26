/**
 * basis v2 — skill match list (web DOM renderer).
 *
 * Renders an INJECTED match list (`buildOfferingMatches`) as one row per match,
 * each carrying a label + a source badge (human / agent / via-hop). The host
 * supplies the matches; no fetching or local discovery happens here. Empty
 * input shows a "no matches" state. Pure render → unit-testable under
 * happy-dom; mirrors circleStream's list renderer.
 *
 * Two places paint it: a page of its own (with `onBack`), and inline under the asker's own ask on the noticeboard
 * (with `onAsk` / `onSkip`, and `onSendAsk` + `askStateOf` where a question can be sent: then Ask asks, and `onAsk` opens
 * the conversation afterwards — one pair of buttons per match; no back, no empty state, since the ask hides an empty list).
 */
import { buildOfferingMatches } from '@onderling/kring-host/circleOfferings';
import { translatorOr } from '../../src/locales/translatorOr.js';
import { renderOfferingAsk } from './offeringAskForm.js';

export function renderOfferingMatches(container, {
  matches = [], t, onBack, backLabel = '', onAsk, onSkip, onSendAsk = null, askStateOf = null,
} = {}) {
  const tr = translatorOr(t, 'circleOfferingMatches.js');
  container.innerHTML = '';
  container.classList.add('circle-offering-matches');

  // inside a noticeboard post (its one user today) there is nowhere to go back to: no back link, never a dead one
  if (typeof onBack === 'function' && backLabel) {
    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'cc-btn cc-btn--quiet circle-offering-matches__back';
    back.textContent = backLabel;
    back.addEventListener('click', () => onBack());
    container.appendChild(back);
  }

  const head = document.createElement('h2');
  head.className = 'circle-offering-matches__title';
  head.textContent = tr(typeof onAsk === 'function' ? 'circle.offerings.matches_for_ask' : 'circle.offerings.matches_title');
  container.appendChild(head);

  const rows = buildOfferingMatches({ matches });
  const awayIds = new Set(matches.filter((m) => m?.away).map((m) => m.id));

  if (!rows.length) {
    const empty = document.createElement('div');
    empty.className = 'circle-offering-matches__empty';
    empty.textContent = tr('circle.offerings.no_matches');
    container.appendChild(empty);
    return container;
  }

  const list = document.createElement('div');
  list.className = 'circle-offering-matches__list';
  for (const row of rows) {
    const el = document.createElement('div');
    el.className = 'circle-offering-matches__row';
    el.dataset.matchId = row.id;
    el.dataset.source = row.source;

    const label = document.createElement('span');
    label.className = 'circle-offering-matches__label';
    label.textContent = row.label;
    el.appendChild(label);

    const badge = document.createElement('span');
    badge.className = 'circle-offering-matches__badge';
    badge.dataset.source = row.source;
    badge.textContent = tr(`circle.offerings.source.${row.source}`);
    el.appendChild(badge);

    if (row.offering) {
      const what = document.createElement('span');
      what.className = 'circle-offering-matches__offering';
      what.textContent = row.offering;
      el.appendChild(what);
    }

    const act = (cls, labelKey, fn) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `cc-btn ${cls}`;
      b.textContent = tr(labelKey);
      b.addEventListener('click', () => fn(row));
      el.appendChild(b);
    };
    if (typeof onSendAsk === 'function' && row.offering) {
      const ask = document.createElement('div');
      ask.className = 'cc-ask';
      el.appendChild(renderOfferingAsk(ask, { tr, state: askStateOf(row), away: awayIds.has(row.id), askClass: 'circle-offering-matches__ask',
        onSend: (text) => onSendAsk(row, text), onOpen: typeof onAsk === 'function' ? () => onAsk(row) : null }));
    } else if (typeof onAsk === 'function') act('cc-btn--primary circle-offering-matches__ask', 'circle.offerings.match_ask', onAsk);
    if (typeof onSkip === 'function') act('cc-btn--quiet circle-offering-matches__skip', 'circle.offerings.match_skip', onSkip);

    list.appendChild(el);
  }
  container.appendChild(list);

  return container;
}
