// @vitest-environment happy-dom
import { describe, it, expect, vi } from 'vitest';
import { renderCircleView } from '../../web/v2/circleView.js';
import { createInputHistory } from '../../src/v2/commandSuggest.js';
import { circleChatMessageEvent } from '@onderling/kring-host/circleBroadcast';

const t = (key, params) =>
  params && params.count != null ? `${key}:${params.count}` : key;

function mount() {
  const el = document.createElement('div');
  document.body.appendChild(el);
  return el;
}

const circle = { id: 'g1', name: 'Selwerd', memberCount: 87 };

// 'yesterday' is a CALENDAR day: noon of the day before, never now − 24 h (on a clock-change day that lands on the same date)
const yestDay = new Date(); yestDay.setDate(yestDay.getDate() - 1); yestDay.setHours(12, 0, 0, 0);
const yest = yestDay.getTime();
const now  = Date.now();

// `senderLabel` is what `chatRows` stamps through the reveal ladder; the renderer paints it and
// ignores any payload `senderDisplay` (which could be a wire-claimed name). Rows here carry the
// stamp directly, as a stamped row would.
const rows = [
  // newest-first (matches buildCircleStream output)
  {
    id: 'r3', ts: now,        app: 'household', type: 'chat-message',
    actor: 'Pieter', circleId: 'g1', senderLabel: 'Pieter',
    event: { id: 'r3', type: 'chat-message', payload: { text: 'Bedankt!', senderDisplay: 'Pieter' } },
  },
  {
    id: 'r2', ts: now - 60_000, app: 'pinboard', type: 'circle-post',
    actor: 'Pieter', circleId: 'g1', senderLabel: 'Pieter',
    event: { id: 'r2', type: 'circle-post', payload: { kind: 'offer', text: 'Boekje te geef.', authorName: 'Pieter' } },
  },
  {
    id: 'r1', ts: yest, app: 'pinboard', type: 'circle-post',
    actor: 'Anne', circleId: 'g1', senderLabel: 'Anne',
    event: { id: 'r1', type: 'circle-post', payload: { kind: 'ask', text: 'Heeft iemand een ladder t/m vrijdag?', authorName: 'Anne' } },
  },
];

describe('renderCircleView · SP-13.2 chat-style circle view', () => {
  it('renders header (back + title + members meta)', () => {
    const el = mount();
    renderCircleView(el, { circle, rows, t });
    expect(el.querySelector('.circle-view__back').textContent).toBe('‹ circle.tab.circles');
    expect(el.querySelector('.circle-view__title').textContent).toBe('Selwerd');
    expect(el.querySelector('.circle-view__meta').textContent).toBe('circle.members:87');
  });

  it('renders message bubbles chronologically (oldest at top)', () => {
    const el = mount();
    renderCircleView(el, { circle, rows, t });
    const bubbles = el.querySelectorAll('.circle-view__bubble');
    expect([...bubbles].map((b) => b.dataset.rowId)).toEqual(['r1', 'r2', 'r3']);
  });

  it('groups bubbles under dated day-dividers', () => {
    const el = mount();
    renderCircleView(el, { circle, rows, t });
    const days = el.querySelectorAll('.circle-view__day');
    expect(days.length).toBe(2);
    // First divider = yesterday's date (precedes r1).
    expect(days[0].textContent).toBe('circle.view.day_yesterday');
    // Second divider = today's date (precedes r2 + r3).
    expect(days[1].textContent).toBe('circle.view.day_today');
  });

  it('shows the item kind chip (the shared vocabulary, translated) on bubbles whose payload carries a kind ≠ message', () => {
    const el = mount();
    renderCircleView(el, { circle, rows, t });
    const bubbles = el.querySelectorAll('.circle-view__bubble');
    // r1 ask, r2 offer, r3 chat-message (no chip). An ask is a request in the item vocabulary; never the raw kind.
    const k0 = bubbles[0].querySelector('.circle-view__bubble-kind');
    expect(k0.dataset.kind).toBe('request');
    expect(k0.textContent).toContain(t('circle.embed.type.request'));
    expect(k0.textContent).not.toMatch(/ASK/);
    expect(bubbles[1].querySelector('.circle-view__bubble-kind').dataset.kind).toBe('offer');
    expect(bubbles[2].querySelector('.circle-view__bubble-kind')).toBeNull();
  });

  it('renders sender label + body text + substrate action chips', () => {
    const el = mount();
    renderCircleView(el, { circle, rows, t });
    const bubbles = el.querySelectorAll('.circle-view__bubble');
    // r1 = ask → [help, ignore] via streamActions.
    expect(bubbles[0].querySelector('.circle-view__bubble-sender').textContent).toBe('Anne');
    expect(bubbles[0].querySelector('.circle-view__bubble-text').textContent)
      .toBe('Heeft iemand een ladder t/m vrijdag?');
    const acts = bubbles[0].querySelectorAll('.circle-view__bubble-action');
    expect([...acts].map((b) => b.dataset.action)).toEqual(['help', 'ignore']);
  });

  it('renders the inline composer when onSend is wired', () => {
    const el = mount();
    renderCircleView(el, { circle, rows, t });
    expect(el.querySelector('.circle-view__composer')).toBeNull();

    const el2 = mount();
    const onSend = vi.fn();
    renderCircleView(el2, { circle, rows, t, onSend });
    const form  = el2.querySelector('.circle-view__composer');
    const input = el2.querySelector('.circle-view__composer-input');
    expect(form).not.toBeNull();
    expect(input.placeholder).toBe('circle.view.composer_placeholder');
  });

  it('composer submit fires onSend(text) and clears the input', () => {
    const el = mount();
    const onSend = vi.fn();
    renderCircleView(el, { circle, rows, t, onSend });
    const input = el.querySelector('.circle-view__composer-input');
    const form  = el.querySelector('.circle-view__composer');
    input.value = '  Hoi circle!  ';
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(onSend.mock.calls[0][0]).toBe('Hoi circle!');
    expect(input.value).toBe('');
  });

  it('composer ignores empty / whitespace-only submits', () => {
    const el = mount();
    const onSend = vi.fn();
    renderCircleView(el, { circle, rows, t, onSend });
    const input = el.querySelector('.circle-view__composer-input');
    const form  = el.querySelector('.circle-view__composer');
    input.value = '   ';
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(onSend).not.toHaveBeenCalled();
  });

  it('composer honours a circle-specific placeholder when the host passes one', () => {
    const el = mount();
    renderCircleView(el, {
      circle, rows, t, onSend: () => {},
      composerPlaceholder: 'Schrijf naar de circle…',
    });
    expect(el.querySelector('.circle-view__composer-input').placeholder)
      .toBe('Schrijf naar de circle…');
  });

  it('empty state shows when rows = []', () => {
    const el = mount();
    renderCircleView(el, { circle, rows: [], t });
    expect(el.querySelector('.circle-view__empty').textContent).toBe('circle.view.empty');
    expect(el.querySelectorAll('.circle-view__bubble')).toHaveLength(0);
  });

  it('the ⋯ opens the shared window titled with the circle; a repaint under it leaves it open; a choice closes it', () => {
    const el = mount();
    const onSettings = vi.fn();
    const paint = (c = circle) => renderCircleView(el, { circle: c, rows, t, more: { settings: onSettings }, viewerIsAdmin: true });
    const win = () => document.querySelector('.circle-view__more-menu');
    paint(); paint();
    expect(win(), 'a repaint opens nothing').toBeNull();
    el.querySelector('.circle-view__more').click();
    expect(win().querySelector('.cc-window__title').textContent).toBe(circle.name);
    paint({ ...circle, memberCount: 88 });   // a member came in while the person was choosing
    expect(win()).not.toBeNull();
    const row = win().querySelector('.circle-view__more-item[data-action="settings"]');
    expect(row.querySelector('.cc-row__mark').textContent, 'a row that opens a place ends in ›').toBe('›');
    row.click();
    expect(onSettings).toHaveBeenCalledTimes(1);
    expect(win(), 'chosen: closed').toBeNull();
  });

  it('overflow menu hides until a `more` action is provided; its ✕ closes it without a choice', () => {
    const el = mount();
    renderCircleView(el, { circle, rows, t });
    expect(el.querySelector('.circle-view__more')).toBeNull();

    const el2 = mount();
    const onSettings = vi.fn();
    // As an ADMIN: settings is reserved for the circle's admins and waits greyed for anyone else (menuAdminOnly.test.js).
    renderCircleView(el2, { circle, rows, t, more: { settings: onSettings }, viewerIsAdmin: true });
    const trigger = el2.querySelector('.circle-view__more');
    expect(trigger).not.toBeNull();
    expect(document.querySelector('.circle-view__more-menu')).toBeNull();
    trigger.click();
    document.querySelector('.circle-view__more-menu .cc-window__close').click();
    expect(document.querySelector('.circle-view__more-menu')).toBeNull();
    expect(onSettings).not.toHaveBeenCalled();
  });

  it('fires onAction with action + row on a bubble action button click', () => {
    const el = mount();
    const onAction = vi.fn();
    renderCircleView(el, { circle, rows, t, onAction });
    el.querySelector('.circle-view__bubble .circle-view__bubble-action[data-action=help]').click();
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onAction.mock.calls[0][0].action).toBe('help');
    expect(onAction.mock.calls[0][1].id).toBe('r1');
  });

  // ── Mandate ("entrust") — owner-only action + legibility on task rows ────────
  describe('entrust (mandate) action', () => {
    const choreRow = {
      id: 'chore-1', ts: now, circleId: circle.id, type: 'circle-post', actor: 'Anne',
      event: { id: 'chore-1', type: 'circle-post', payload: { kind: 'chore', text: 'Vuilnis buiten zetten', ref: 'task-77', addedBy: 'https://me.example/#me' } },
    };

    it('is hidden by default (no viewer signals threaded)', () => {
      const el = mount();
      renderCircleView(el, { circle, rows: [choreRow], t });
      expect(el.querySelector('.circle-view__bubble-action[data-action=mandate]')).toBeNull();
    });

    it('appears for the owner (viewer WebID matches the row creator)', () => {
      const el = mount();
      renderCircleView(el, { circle, rows: [choreRow], t, viewerWebid: 'https://me.example/#me' });
      const btn = el.querySelector('.circle-view__bubble-action[data-action=mandate]');
      expect(btn).not.toBeNull();
      expect(btn.classList.contains('circle-view__bubble-action--mandate')).toBe(true);
    });

    it('stays hidden for a non-owner viewer', () => {
      const el = mount();
      renderCircleView(el, { circle, rows: [choreRow], t, viewerWebid: 'https://someone-else.example/#me' });
      expect(el.querySelector('.circle-view__bubble-action[data-action=mandate]')).toBeNull();
    });

    it('appears for a circle admin', () => {
      const el = mount();
      renderCircleView(el, { circle, rows: [choreRow], t, viewerIsAdmin: true });
      expect(el.querySelector('.circle-view__bubble-action[data-action=mandate]')).not.toBeNull();
    });

    it('onAction receives the mandate action carrying the taskId', () => {
      const el = mount();
      const onAction = vi.fn();
      renderCircleView(el, { circle, rows: [choreRow], t, onAction, viewerIsAdmin: true });
      el.querySelector('.circle-view__bubble-action[data-action=mandate]').click();
      expect(onAction.mock.calls[0][0].action).toBe('mandate');
      expect(onAction.mock.calls[0][0].payload.taskId).toBe('task-77');
    });

    it('renders the legibility list when a task row carries source.taskGrants', () => {
      const el = mount();
      const withGrants = {
        ...choreRow,
        event: { ...choreRow.event, payload: { ...choreRow.event.payload, taskGrants: [{ member: 'https://alice.example/#me', skill: 'off-baking' }] } },
      };
      renderCircleView(el, { circle, rows: [withGrants], t });
      expect(el.querySelectorAll('.cc-mandate-legibility__item')).toHaveLength(1);
    });
  });

  /* ─── — per-circle bottom tabs ─── */

  const circleTabs = [
    { id: 'conversation',  label: 'CONVERSATION' },
    { id: 'noticeboard', label: 'NOTICEBOARD' },
    { id: 'members',    label: 'MEMBERS' },
  ];

  it('tab bar hides when fewer than 2 tabs are supplied', () => {
    const el = mount();
    renderCircleView(el, { circle, rows, t, tabs: [{ id: 'conversation', label: 'CONVERSATION' }] });
    expect(el.querySelector('.circle-view__tabs')).toBeNull();
  });

  it('renders one tab button per entry with the active one marked', () => {
    const el = mount();
    renderCircleView(el, { circle, rows, t, tabs: circleTabs, activeTab: 'noticeboard' });
    const btns = el.querySelectorAll('.circle-view__tab');
    expect([...btns].map((b) => b.dataset.tab)).toEqual(['conversation', 'noticeboard', 'members']);
    expect(el.querySelector('.circle-view__tab.is-active').dataset.tab).toBe('noticeboard');
  });

  it('a non-CONVERSATION tab whose surface is not there paints nothing — no placeholder, no bubbles', () => {
    const el = mount();
    renderCircleView(el, { circle, rows, t, tabs: circleTabs, activeTab: 'noticeboard' });
    expect(el.querySelector('.circle-view__placeholder')).toBeNull();
    // Bubble list is suppressed for non-chat tabs.
    expect(el.querySelectorAll('.circle-view__bubble')).toHaveLength(0);
  });

  it('CONVERSATION tab still renders the bubble list', () => {
    const el = mount();
    renderCircleView(el, { circle, rows, t, tabs: circleTabs, activeTab: 'conversation' });
    expect(el.querySelector('.circle-view__placeholder')).toBeNull();
    expect(el.querySelectorAll('.circle-view__bubble')).toHaveLength(3);
  });

  it('clicking a tab fires onTab(id); clicking the active one fires it too, so the open tab re-reads', () => {
    const el = mount();
    const onTab = vi.fn();
    renderCircleView(el, { circle, rows, t, tabs: circleTabs, activeTab: 'conversation', onTab });
    el.querySelector('.circle-view__tab[data-tab=members]').click();
    expect(onTab).toHaveBeenCalledTimes(1);
    expect(onTab.mock.calls[0][0]).toBe('members');
    el.querySelector('.circle-view__tab[data-tab=conversation]').click();
    expect(onTab).toHaveBeenCalledTimes(2);   // a re-tap on the active tab re-reads it (the board's new answers)
    expect(onTab.mock.calls[1][0]).toBe('conversation');
  });

  it('defaults activeTab to the first tab id when caller omits it', () => {
    const el = mount();
    renderCircleView(el, { circle, rows, t, tabs: circleTabs });
    expect(el.querySelector('.circle-view__tab.is-active').dataset.tab).toBe('conversation');
  });

  it('the chat composer belongs to the conversation tab — hidden under Leden (2026-09-08; was: every tab)', () => {
    // v2 §1's boards showed the composer under every tab; under Leden it only confused people. The rule is
    // shared (circleTabs.chatComposerVisible) so mobile hides it on the same tabs.
    const el = mount();
    renderCircleView(el, { circle, rows, t, tabs: circleTabs, activeTab: 'members', onSend: () => {} });
    expect(el.querySelector('.circle-view__composer')).toBeNull();
    const el2 = mount();
    renderCircleView(el2, { circle, rows, t, tabs: circleTabs, activeTab: 'conversation', onSend: () => {} });
    expect(el2.querySelector('.circle-view__composer')).not.toBeNull();
    const el3 = mount();
    renderCircleView(el3, { circle, rows, t, tabs: circleTabs, activeTab: 'tasks', onSend: () => {} });
    expect(el3.querySelector('.circle-view__composer')).toBeNull();
  });

  /* ─── — Chat ↔ Screen header pill (v2 §4 "De mode switch") ─── */

  it('view-toggle pill hides unless onViewMode is wired', () => {
    const el = mount();
    renderCircleView(el, { circle, rows, t });
    expect(el.querySelector('.circle-view__view-toggle')).toBeNull();
  });

  it('the alpha paints ONE view mode, so no pill even when onViewMode is wired (alphaSurface.js)', () => {
    // The scherm view is a stub ("komt in een vervolg-slice"); the pill that reached it is hidden, not
    // removed — widening ALPHA_VIEW_MODES brings back the two buttons, the active mark, and the click
    // wiring below, which stay in the renderer.
    const el = mount();
    const onViewMode = vi.fn();
    renderCircleView(el, { circle, rows, t, viewMode: 'chat', onViewMode });
    expect(el.querySelector('.circle-view__view-toggle')).toBeNull();
    expect(el.querySelectorAll('.circle-view__view-toggle-btn').length).toBe(0);
    expect(onViewMode).not.toHaveBeenCalled();
  });

  it('screen-mode renders the screen body (α.1c) and suppresses bubbles', () => {
    // No screenBlocks wired → renderCircleScreen falls through to its
    // own empty-state.  The body must contain a circle-screen subtree
    // (not chat bubbles).
    const el = mount();
    renderCircleView(el, { circle, rows, t, viewMode: 'screen', onViewMode: () => {} });
    expect(el.querySelector('.circle-screen')).not.toBeNull();
    expect(el.querySelector('.circle-screen__empty').textContent).toBe('circle.screen.empty');
    expect(el.querySelectorAll('.circle-view__bubble')).toHaveLength(0);
  });

  it('screen-mode with screenBlocks renders each materialized block', () => {
    const el = mount();
    const blocks = [
      { blockId: 'b1', type: 'announcement', status: 'ok', content: { text: 'Hi!' } },
      { blockId: 'b2', type: 'text',         status: 'ok', content: { text: 'meer hier' } },
    ];
    renderCircleView(el, {
      circle, rows, t,
      viewMode: 'screen', onViewMode: () => {},
      screenBlocks: blocks,
    });
    expect(el.querySelectorAll('.circle-screen__block')).toHaveLength(2);
    expect(el.querySelector('.circle-screen__block--announcement')).not.toBeNull();
    expect(el.querySelector('.circle-screen__block--text')).not.toBeNull();
  });

  it('screen-mode suppresses the composer even when onSend is wired', () => {
    const el = mount();
    renderCircleView(el, {
      circle, rows, t, viewMode: 'screen', onViewMode: () => {}, onSend: () => {},
    });
    expect(el.querySelector('.circle-view__composer')).toBeNull();
  });

  it('screen-mode suppresses the bottom tab bar even when ≥ 2 tabs are wired', () => {
    const el = mount();
    renderCircleView(el, {
      circle, rows, t, viewMode: 'screen', onViewMode: () => {}, tabs: circleTabs,
    });
    expect(el.querySelector('.circle-view__tabs')).toBeNull();
  });

  /* ─── δ.2 — per-message delivery state ─── */

  // Local-actor rows mimic what showCircle's onSend appends: actor === LOCAL_ACTOR
  // and type === 'chat-message'.  Circle-post mirrors are NOT locally-sent so
  // they never get a delivery icon, even when the actor coincidentally matches.
  const LOCAL = 'me';
  const localRow = {
    id: 'mine-1', ts: now + 5_000, app: 'circle', type: 'chat-message',
    actor: LOCAL, circleId: 'g1',
    event: { id: 'mine-1', type: 'chat-message', payload: { text: 'Hallo!', kind: 'chat-message' } },
  };

  it('locally-sent bubble shows a clock icon when delivery state is pending', () => {
    const el = mount();
    renderCircleView(el, {
      circle, rows: [localRow], t,
      deliveryStateFor: (id) => (id === 'mine-1' ? 'pending' : null),
      localActor: LOCAL,
    });
    const bubble = el.querySelector('[data-row-id="mine-1"]');
    const icon = bubble.querySelector('.circle-view__bubble-delivery--pending');
    expect(icon).not.toBeNull();
    expect(icon.getAttribute('aria-label')).toBe('circle.chat.delivery.pending');
  });

  it('clock icon disappears once delivery state flips to sent (happy path = no icon)', () => {
    const el = mount();
    renderCircleView(el, {
      circle, rows: [localRow], t,
      deliveryStateFor: () => 'sent',
      localActor: LOCAL,
    });
    const bubble = el.querySelector('[data-row-id="mine-1"]');
    expect(bubble.querySelector('.circle-view__bubble-delivery')).toBeNull();
  });

  it('failed state renders a warning button + tap fires onRetryDelivery(msgId)', () => {
    const el = mount();
    const onRetryDelivery = vi.fn();
    renderCircleView(el, {
      circle, rows: [localRow], t,
      deliveryStateFor: () => 'failed',
      localActor: LOCAL,
      onRetryDelivery,
    });
    const btn = el.querySelector('.circle-view__bubble-delivery--failed');
    expect(btn).not.toBeNull();
    expect(btn.tagName).toBe('BUTTON');
    expect(btn.getAttribute('aria-label')).toBe('circle.chat.delivery.failed');
    btn.click();
    expect(onRetryDelivery).toHaveBeenCalledTimes(1);
    expect(onRetryDelivery).toHaveBeenCalledWith('mine-1');
  });

  it('peer messages (actor ≠ local) never get a delivery icon, even with state set', () => {
    const el = mount();
    renderCircleView(el, {
      circle, rows, t,                              // rows[0] = Anne (not LOCAL)
      deliveryStateFor: () => 'pending',
      localActor: LOCAL,
    });
    expect(el.querySelector('.circle-view__bubble-delivery')).toBeNull();
  });

  it('non-chat-message local rows (e.g. circle-post mirror) get no delivery icon', () => {
    const el = mount();
    const localPost = {
      id: 'mine-circle', ts: now + 1_000, app: 'pinboard', type: 'circle-post',
      actor: LOCAL, circleId: 'g1',
      event: { id: 'mine-circle', type: 'circle-post', payload: { kind: 'offer', text: 'Hi' } },
    };
    renderCircleView(el, {
      circle, rows: [localPost], t,
      deliveryStateFor: () => 'pending',
      localActor: LOCAL,
    });
    expect(el.querySelector('.circle-view__bubble-delivery')).toBeNull();
  });

  it('no delivery icon renders when the host omits the delivery-state plumbing', () => {
    const el = mount();
    renderCircleView(el, { circle, rows: [localRow], t });
    expect(el.querySelector('.circle-view__bubble-delivery')).toBeNull();
  });
});

describe('renderCircleView · bulletin restyle (bot card · transparency · consent)', () => {
  const botRow = (payload) => ({
    id: 'b1', ts: now, app: 'circle', type: 'chat-message', actor: 'bot', circleId: 'g1',
    event: { id: 'b1', type: 'chat-message', actor: 'bot', payload: { text: 'Klaar.', ...payload } },
  });

  it('CONVERSATION renders the chat card wrapping the log, but NO assistant-header strip on a group circle (no botLabel)', () => {
    const el = mount();
    renderCircleView(el, { circle, rows, t });   // no botLabel → group / non-bot → gate closed
    const card = el.querySelector('.circle-view__chat-card');
    expect(card).not.toBeNull();
    // the head strip is gated OFF without a 1:1-bot botLabel
    expect(card.querySelector('.circle-view__bot-head')).toBeNull();
    expect(card.querySelector('.circle-view__bot-dot')).toBeNull();
    expect(card.querySelector('.circle-view__bot-name')).toBeNull();
    // the message log still lives inside the card
    expect(card.querySelector('.circle-view__list')).not.toBeNull();
  });

  it('shows the assistant-header strip (green dot + name) ONLY with a 1:1-bot botLabel', () => {
    const el = mount();
    renderCircleView(el, { circle, rows, t, botLabel: 'de uitleg-bot' });
    const card = el.querySelector('.circle-view__chat-card');
    expect(card.querySelector('.circle-view__bot-head')).not.toBeNull();
    expect(card.querySelector('.circle-view__bot-dot')).not.toBeNull();
    expect(card.querySelector('.circle-view__bot-name').textContent).toBe('de uitleg-bot');
  });

  it('screen-mode renders no bot card (not the assistant conversation)', () => {
    const el = mount();
    renderCircleView(el, { circle, rows, t, viewMode: 'screen', onViewMode: () => {} });
    expect(el.querySelector('.circle-view__chat-card')).toBeNull();
  });

  it('transparency badge stays dormant when a bot message carries no provenance', () => {
    const el = mount();
    renderCircleView(el, { circle, rows: [botRow({})], t });
    expect(el.querySelector('.circle-view__bubble-provenance')).toBeNull();
  });

  it('transparency badge renders a verbatim string provenance under a bot message', () => {
    const el = mount();
    renderCircleView(el, { circle, rows: [botRow({ provenance: '· direct beantwoord' })], t });
    expect(el.querySelector('.circle-view__bubble-provenance').textContent).toBe('· direct beantwoord');
  });

  it('transparency badge localizes an object provenance ({ llmUsed })', () => {
    const el = mount();
    renderCircleView(el, { circle, rows: [botRow({ provenance: { llmUsed: false } })], t });
    expect(el.querySelector('.circle-view__bubble-provenance').textContent).toBe('circle.view.provenance_direct');
    const el2 = mount();
    renderCircleView(el2, { circle, rows: [botRow({ provenance: { llmUsed: true } })], t });
    expect(el2.querySelector('.circle-view__bubble-provenance').textContent).toBe('circle.view.provenance_llm');
  });

  it('a consent bubble gets the --consent card variant + primary/secondary button classes', () => {
    const el = mount();
    const consentRow = botRow({
      consent: true,
      buttons: [
        { action: 'llm:yes', label: 'ja, doorsturen', variant: 'primary' },
        { action: 'llm:no', label: 'nee, ik kies zelf', variant: 'secondary' },
      ],
    });
    renderCircleView(el, { circle, rows: [consentRow], t, onEmbedButton: vi.fn() });
    const bubble = el.querySelector('.circle-view__bubble--consent');
    expect(bubble).not.toBeNull();
    expect(bubble.querySelector('.circle-view__consent-btn--primary').textContent).toBe('ja, doorsturen');
    expect(bubble.querySelector('.circle-view__consent-btn--secondary').textContent).toBe('nee, ik kies zelf');
  });
});

describe('renderCircleView · composer parity (slash-suggest + permission gate)', () => {
  const catalogue = { opsById: new Map([
    ['addTask',      { op: { id: 'addTask',      surfaces: { slash: { command: '/addtask' },       chat: { hint: 'add a task' } } } }],
    ['completeTask', { op: { id: 'completeTask', surfaces: { slash: { command: '/complete-task' }, chat: { hint: 'finish a task' } } } }],
  ]) };

  it('permission gate: canPost=false renders a read-only note in place of the composer', () => {
    const el = mount();
    renderCircleView(el, { circle, rows, t, onSend: () => {}, canPost: false });
    expect(el.querySelector('.circle-view__composer')).toBeNull();
    const note = el.querySelector('.circle-view__composer-disabled');
    expect(note).not.toBeNull();
    expect(note.textContent).toBe('circle.view.chat_disabled');
  });

  it('permission gate: canPost (default) renders the composer form, no note', () => {
    const el = mount();
    renderCircleView(el, { circle, rows, t, onSend: () => {} });
    expect(el.querySelector('.circle-view__composer')).not.toBeNull();
    expect(el.querySelector('.circle-view__composer-disabled')).toBeNull();
  });

  it('slash-suggest: typing "/" opens the dropdown; a space (into args) closes it', () => {
    const el = mount();
    renderCircleView(el, { circle, rows, t, onSend: () => {}, catalogue });
    const input = el.querySelector('.circle-view__composer-input');
    const suggest = el.querySelector('.circle-view__suggest');
    input.value = '/';
    input.dispatchEvent(new Event('input'));
    expect(suggest.hidden).toBe(false);
    // The circle's own commands come first, then this DEVICE's — `/whoami` and the rest are things this
    // device does, equally true in every circle, so they ride alongside what the place offers rather
    // than being scoped away by it. (They were typeable before this and discoverable nowhere.)
    const shown = [...el.querySelectorAll('.circle-view__suggest-item')].map((li) => li.textContent);
    expect(shown.length).toBeGreaterThan(2);
    expect(shown.filter((x) => /addtask|complete-task/.test(x)).length, "the place's own are offered").toBe(2);
    expect(shown.some((x) => !/addtask|complete-task/.test(x)), "and so are the device's").toBe(true);
    // …and typing toward one finds it: the list is ranked by what is being typed, not by who owns it.
    input.value = '/wh';
    input.dispatchEvent(new Event('input'));
    expect([...el.querySelectorAll('.circle-view__suggest-item')].map((li) => li.textContent).join(' '))
      .toContain('/whoami');
    input.value = '/addtask milk';
    input.dispatchEvent(new Event('input'));
    expect(suggest.hidden).toBe(true);
  });

  it('slash-suggest: a prefix filters the list', () => {
    const el = mount();
    renderCircleView(el, { circle, rows, t, onSend: () => {}, catalogue });
    const input = el.querySelector('.circle-view__composer-input');
    input.value = '/comp';
    input.dispatchEvent(new Event('input'));
    expect([...el.querySelectorAll('.circle-view__suggest-cmd')].map((n) => n.textContent)).toEqual(['/complete-task']);
  });

  it('no catalogue → no suggest dropdown wiring (composer still works)', () => {
    const el = mount();
    renderCircleView(el, { circle, rows, t, onSend: () => {} });
    const input = el.querySelector('.circle-view__composer-input');
    input.value = '/';
    input.dispatchEvent(new Event('input'));
    expect(el.querySelector('.circle-view__suggest').hidden).toBe(true);
  });

  it('history: submit records the message into the injected history (ArrowUp would recall it)', () => {
    const el = mount();
    const history = createInputHistory();
    const onSend = vi.fn();
    renderCircleView(el, { circle, rows, t, onSend, catalogue, history });
    const input = el.querySelector('.circle-view__composer-input');
    input.value = 'hello circle';
    el.querySelector('.circle-view__composer').dispatchEvent(new Event('submit'));
    expect(onSend).toHaveBeenCalledWith('hello circle');
    expect(history.prev()).toBe('hello circle');
  });
});

describe('renderCircleView · multi-field inline form (mobile MultiFieldFormBubble parity)', () => {
  const pendingForm = {
    kind: 'multi',
    opId: 'respondToItem',
    appOrigin: 'pinboard',
    threadId: null,
    replyShape: 'text',
    prefilledArgs: { itemId: 'i-7' },
    fields: [
      { name: 'body', kind: 'string', label: 'Body' },
      { name: 'when', kind: 'string', label: 'When' },
    ],
    title: 'Complete /respondToItem',
  };

  it('renders a titled form with one labelled input per missing field', () => {
    const el = mount();
    renderCircleView(el, { circle, rows, t, onSend: vi.fn(), pendingForm, onFormSubmit: vi.fn() });
    const form = el.querySelector('.circle-view__form');
    expect(form).toBeTruthy();
    expect(form.querySelector('.circle-view__form-title').textContent).toBe('Complete /respondToItem');
    const inputs = form.querySelectorAll('.circle-view__form-input');
    expect(inputs).toHaveLength(2);
    expect([...form.querySelectorAll('.circle-view__form-label')].map((l) => l.textContent)).toEqual(['Body', 'When']);
    expect(inputs[0].dataset.field).toBe('body');
    expect(inputs[1].dataset.field).toBe('when');
  });

  it('keeps submit disabled until every field is filled', () => {
    const el = mount();
    renderCircleView(el, { circle, rows, t, onSend: vi.fn(), pendingForm, onFormSubmit: vi.fn() });
    const submit = el.querySelector('.circle-view__form-submit');
    const [bodyInput, whenInput] = el.querySelectorAll('.circle-view__form-input');
    expect(submit.disabled).toBe(true);
    bodyInput.value = 'I can help'; bodyInput.dispatchEvent(new Event('input'));
    expect(submit.disabled).toBe(true);          // still one empty
    whenInput.value = 'Friday';     whenInput.dispatchEvent(new Event('input'));
    expect(submit.disabled).toBe(false);         // all filled
  });

  it('submits the collected values to onFormSubmit', () => {
    const el = mount();
    const onFormSubmit = vi.fn();
    renderCircleView(el, { circle, rows, t, onSend: vi.fn(), pendingForm, onFormSubmit });
    const [bodyInput, whenInput] = el.querySelectorAll('.circle-view__form-input');
    bodyInput.value = 'I can help'; bodyInput.dispatchEvent(new Event('input'));
    whenInput.value = 'Friday';     whenInput.dispatchEvent(new Event('input'));
    el.querySelector('.circle-view__form').dispatchEvent(new Event('submit'));
    expect(onFormSubmit).toHaveBeenCalledWith({ body: 'I can help', when: 'Friday' });
  });

  it('does not submit while a field is still empty (gated)', () => {
    const el = mount();
    const onFormSubmit = vi.fn();
    renderCircleView(el, { circle, rows, t, onSend: vi.fn(), pendingForm, onFormSubmit });
    const [bodyInput] = el.querySelectorAll('.circle-view__form-input');
    bodyInput.value = 'I can help'; bodyInput.dispatchEvent(new Event('input'));
    el.querySelector('.circle-view__form').dispatchEvent(new Event('submit'));
    expect(onFormSubmit).not.toHaveBeenCalled();
  });

  it('renders no form when pendingForm is null', () => {
    const el = mount();
    renderCircleView(el, { circle, rows, t, onSend: vi.fn() });
    expect(el.querySelector('.circle-view__form')).toBeNull();
  });

  it('suppresses the form in screen view-mode (not a chat surface)', () => {
    const el = mount();
    renderCircleView(el, { circle, rows, t, onSend: vi.fn(), pendingForm, onFormSubmit: vi.fn(), viewMode: 'screen' });
    expect(el.querySelector('.circle-view__form')).toBeNull();
  });
});

describe('renderCircleView · noticeboard tab → noticeboard (S1 #1)', () => {
  const tabs = [
    { id: 'conversation', feature: 'chat', labelKey: 'circle.tabs.conversation' },
    { id: 'noticeboard', feature: 'noticeboard', labelKey: 'circle.tabs.noticeboard' },
  ];

  it('renders the noticeboard (not the tab-coming placeholder) when noticeboard is active', () => {
    const onPost = vi.fn();
    const el = mount();
    renderCircleView(el, {
      circle, rows, t, onSend: vi.fn(),
      tabs, activeTab: 'noticeboard',
      noticeboard: { posts: [{ id: 'p1', type: 'ask', text: 'boormachine?', mine: false }], intent: 'ask', onPost },
    });
    // noticeboard body present, placeholder absent
    expect(el.querySelector('.cc-noticeboard')).not.toBeNull();
    expect(el.querySelector('.circle-view__placeholder')).toBeNull();
    expect(el.querySelector('.cc-noticeboard__post-row')).not.toBeNull();
    // the chat composer is suppressed (the noticeboard owns its own)
    expect(el.querySelector('.circle-view__composer')).toBeNull();
  });

  // the view once copied the board's options by name, and three built things never reached a person
  it('hands the board everything its host gives it: the kept words, the quiet offer, Ask under a match', () => {
    const el = mount();
    const onDraft = vi.fn(); const onAction = vi.fn();
    const state = { open: false, text: 'boormachine?', busy: false, said: null };
    renderCircleView(el, {
      circle, rows, t, onSend: vi.fn(), tabs, activeTab: 'noticeboard',
      noticeboard: {
        posts: [{ id: 'p1', type: 'ask', text: 'boormachine?', mine: true, matches: [{ webid: 'w-bram', label: 'Bram', offering: 'boormachine uitlenen' }] }],
        intent: 'ask', onPost: vi.fn(), onAction, draft: 'half een zin', onDraft, quietOffer: { word: 'gereedschap' },
        onSendAsk: vi.fn(), askStateOf: () => state,
      },
    });
    const input = el.querySelector('.cc-noticeboard__input');
    expect(input.value).toBe('half een zin');
    input.value = 'half een zin meer'; input.dispatchEvent(new Event('input'));
    expect(onDraft).toHaveBeenCalledWith('half een zin meer');
    expect(el.textContent).toContain('circle.match.quiet_offer');
    el.querySelector('.circle-offering-matches__ask').click();
    expect(el.querySelector('.cc-ask__field')?.value, 'Ask opens the field').toBe('boormachine?');
    expect(onAction, 'and does not open the conversation').not.toHaveBeenCalled();
  });

  it('paints nothing (not the conversation) when no noticeboard prop is supplied yet', () => {
    const el = mount();
    renderCircleView(el, { circle, rows, t, onSend: vi.fn(), tabs, activeTab: 'noticeboard' });
    expect(el.querySelector('.cc-noticeboard')).toBeNull();
    expect(el.querySelector('.circle-view__placeholder')).toBeNull();
    expect(el.querySelectorAll('.circle-view__bubble')).toHaveLength(0);
  });
});

// Task #13 Phase 2 — the standing help Q&A lights two dormant restyle seams for real: the per-answer
// transparency badge (payload.provenance) and the LLM-forward consent card (payload.consent).
describe('renderCircleView · help Q&A seams (transparency badge + consent card)', () => {
  const botRow = (opts) => {
    const ev = circleChatMessageEvent({ msgId: 'b1', ts: now, circleId: 'g1', actor: 'bot', text: 'Basis is…', ...opts });
    return [{ id: 'b1', ts: now, app: 'circle', type: 'chat-message', actor: 'bot', circleId: 'g1', event: ev }];
  };

  it('a deterministic hit shows the "answered directly" badge (llmUsed:false)', () => {
    const el = mount();
    renderCircleView(el, { circle, rows: botRow({ provenance: { llmUsed: false } }), t });
    const badge = el.querySelector('.circle-view__bubble-provenance');
    expect(badge).not.toBeNull();
    expect(badge.textContent).toBe('circle.view.provenance_direct');
  });

  it('an LLM answer stamps a verbatim provenance string', () => {
    const el = mount();
    renderCircleView(el, { circle, rows: botRow({ provenance: '· via de vertrouwelijke assistent' }), t });
    expect(el.querySelector('.circle-view__bubble-provenance').textContent).toBe('· via de vertrouwelijke assistent');
  });

  it('a consent bubble styles as the consent card and renders variant buttons', () => {
    const el = mount();
    renderCircleView(el, {
      circle,
      rows: botRow({ consent: true, buttons: [
        { label: 'ja, doorsturen', action: 'help:consent:yes', variant: 'primary' },
        { label: 'nee, ik kies zelf', action: 'help:consent:no', variant: 'secondary' },
      ] }),
      t, onEmbedButton: vi.fn(),
    });
    expect(el.querySelector('.circle-view__bubble--consent')).not.toBeNull();
    expect(el.querySelector('.circle-view__consent-btn--primary')).not.toBeNull();
    expect(el.querySelector('.circle-view__consent-btn--secondary')).not.toBeNull();
  });
});

describe('renderCircleView · §8 message report affordance', () => {
  const chatRows = [{
    id: 'm1', ts: Date.now(), app: 'household', type: 'chat-message', actor: 'Pieter', circleId: 'g1',
    event: { id: 'm1', type: 'chat-message', payload: { text: 'iets vervelends', senderDisplay: 'Pieter' } },
  }];
  const botRows = [{
    id: 'b1', ts: Date.now(), app: 'household', type: 'chat-message', actor: 'bot', circleId: 'g1',
    event: { id: 'b1', type: 'chat-message', payload: { text: 'hoi' } },
  }];

  // the menu a right-click (or a long press) on a line opens: the shared window, rows from messageMenuRows
  const openLineMenu = (el, id) => {
    document.querySelectorAll('.circle-view__message-menu').forEach((n) => n.remove());
    const ev = new Event('contextmenu', { bubbles: true, cancelable: true });
    el.querySelector(`.circle-view__bubble[data-row-id="${id}"]`).dispatchEvent(ev);
    return { prevented: ev.defaultPrevented, item: document.querySelector('.circle-view__message-menu-item[data-action="report"]') };
  };

  it("the bubble holds no report button; ANOTHER member's line has it in its long-press menu, which files the report", () => {
    const el = mount();
    const onReportMessage = vi.fn();
    renderCircleView(el, { circle, rows: chatRows, t, localActor: 'me', onReportMessage });
    expect(el.querySelector('.circle-view__bubble-report')).toBeNull();
    expect(el.querySelector('.circle-view__bubble').textContent).not.toContain('circle.governance.report_message');
    const { prevented, item } = openLineMenu(el, 'm1');
    expect(prevented).toBe(true);
    expect(item.textContent).toContain('circle.governance.report_message');
    item.click();
    expect(onReportMessage).toHaveBeenCalledWith('m1', expect.objectContaining({ id: 'm1' }));
  });

  // reporting is a safety path: it must be reachable without a pointer and without a long press
  const menuItem = () => document.querySelector('.circle-view__message-menu-item[data-action="report"]');
  const shut = () => document.querySelectorAll('.circle-view__message-menu').forEach((n) => n.remove());

  it('the keyboard reaches it: the line takes focus, and the ContextMenu key or Shift+F10 opens its menu', () => {
    for (const init of [{ key: 'ContextMenu' }, { key: 'F10', shiftKey: true }]) {
      shut();
      const el = mount();
      const onReportMessage = vi.fn();
      renderCircleView(el, { circle, rows: chatRows, t, localActor: 'me', onReportMessage });
      const line = el.querySelector('.circle-view__bubble[data-row-id="m1"]');
      expect(line.tabIndex).toBe(0);
      const ev = new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true });
      line.dispatchEvent(ev);
      expect(ev.defaultPrevented, init.key).toBe(true);
      menuItem().click();
      expect(onReportMessage).toHaveBeenCalledWith('m1', expect.objectContaining({ id: 'm1' }));
    }
    shut();
  });

  it('a "⋯" button on the line opens the same menu (iOS Safari fires no contextmenu on a long press)', () => {
    shut();
    const el = mount();
    const onReportMessage = vi.fn();
    renderCircleView(el, { circle, rows: chatRows, t, localActor: 'me', onReportMessage });
    const more = el.querySelector('.circle-view__bubble[data-row-id="m1"] button.circle-view__line-more');
    expect(more).toBeTruthy();
    expect(more.getAttribute('aria-label')).toBe('circle.message_menu.open');
    more.click();
    menuItem().click();
    expect(onReportMessage).toHaveBeenCalledWith('m1', expect.objectContaining({ id: 'm1' }));
    shut();
  });

  it('no "⋯" and no focus stop on a line whose menu has no rows', () => {
    const own = mount();
    renderCircleView(own, { circle, rows: chatRows, t, localActor: 'Pieter', onReportMessage: () => {} });
    expect(own.querySelector('.circle-view__line-more')).toBeNull();
    expect(own.querySelector('.circle-view__bubble').hasAttribute('tabindex')).toBe(false);
  });

  it('no report row (and the browser keeps its own menu) on your OWN line, on a bot line, or when unwired', () => {
    const own = mount();
    renderCircleView(own, { circle, rows: chatRows, t, localActor: 'Pieter', onReportMessage: () => {} });
    expect(openLineMenu(own, 'm1')).toEqual({ prevented: false, item: null });

    const bot = mount();
    renderCircleView(bot, { circle, rows: botRows, t, localActor: 'me', onReportMessage: () => {} });
    expect(openLineMenu(bot, 'b1')).toEqual({ prevented: false, item: null });

    const unwired = mount();
    renderCircleView(unwired, { circle, rows: chatRows, t, localActor: 'me' });
    expect(openLineMenu(unwired, 'm1')).toEqual({ prevented: false, item: null });
  });
});

/*
 * AN OPEN "+" MENU SURVIVES A RENDER of the same circle. The view repaints from an empty container whenever something
 * lands (a message, the circle's settings, its first load); the menu used to live in the composer and a repaint closed
 * it under the person's finger. It is now the shared window, on its own layer, so the repaint does not touch it.
 */
describe('the "+" attach menu (the shared window)', () => {
  const attachMenu = [{ opId: 'embed-time', label: 'circle.attach.appointment' }];
  const props = (c) => ({ circle: c, rows: [], t, onSend: () => {}, attachMenu, onAttachCommand: () => {}, onPinEntry: () => {} });
  const win = () => document.querySelector('.circle-view__attach-menu');

  it('opens "Add to <circle>", with "Pin to +" in words (no pin emoji), and stays open over a render', () => {
    const el = mount();
    renderCircleView(el, props(circle));
    expect(win()).toBeNull();
    el.querySelector('.circle-view__attach').click();
    expect(win().querySelector('.cc-window__title').textContent).toBe('circle.view.attach_title');
    renderCircleView(el, props(circle));   // something landed
    expect(win()).not.toBeNull();
    const pin = win().querySelector('.circle-view__attach-pin');
    expect(pin.textContent).toBe('circle.vandaag.pin_to_plus');
    expect(pin.classList.contains('cc-btn--ghost')).toBe(true);
    expect(win().textContent).not.toContain('📌');
    win().querySelector('.cc-window__close').click();
  });
});
