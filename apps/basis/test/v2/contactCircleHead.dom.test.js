// @vitest-environment happy-dom
/**
 * THE HELP BOT IS A CONTACT, ALSO FROM THE INSIDE (docs/decisions.md 2026-10-23 "The help bot is a contact, not a
 * circle tile"): its conversation lives in the 1:1 help circle underneath, but opened it reads as a conversation with
 * one contact, not as a circle page. Its head goes back to Contacten and says so ("‹ Contacts"), never "‹ Circles"; its
 * title is the contact's name; it paints no circle tabs, no member count and no circle "⋯" menu. An ordinary circle
 * keeps its head (circleHead.dom.test.js). The phone reads the same shared head (basis-mobile circleHeadPhone test).
 */
import { describe, it, expect } from 'vitest';
import { renderCircleView } from '../../web/v2/circleView.js';
import { circleViewHead, CONTACT_HEAD_BACK } from '../../src/v2/circleHead.js';
import { HELP_CIRCLE_ID } from '../../src/v2/helpCircle.js';
import { buildCircleTabs } from '../../src/v2/circleTabs.js';
import { BACK_MARK } from '../../src/v2/uiParts.js';

const words = {
  'circle.tab.circles': 'Circles', 'circle.tab.contacten': 'Contacts', 'circle.onboarding.help_name': 'Onderling',
  'circle.help.circle_name': 'Help', 'circle.view.more': 'More',
};
const t = (key, params) => (params && params.count != null ? `${key}:${params.count}` : (words[key] ?? key));
const tabs = buildCircleTabs({ features: { chat: true, noticeboard: true, lists: true, tasks: true } }, t);
const help = { id: HELP_CIRCLE_ID, name: 'Help', memberCount: 2 };
const club = { id: 'g1', name: 'Club Zuid', memberCount: 3 };
const more = { settings: () => {}, mine: () => {} };

function mount() { const el = document.createElement('div'); document.body.appendChild(el); return el; }

describe('a contact opened from the inside', () => {
  it('the shared head: back to Contacten by its tab word, the contact\'s name, only the conversation, no circle parts', () => {
    const h = circleViewHead(help, t, tabs);
    expect(h.back).toEqual({ to: CONTACT_HEAD_BACK.to, place: 'Contacts', text: `${BACK_MARK} Contacts` });
    expect(h.title).toBe('Onderling');
    expect(h.tabs.map((x) => x.id)).toEqual(['conversation']);
    expect(h.menu).toBe(false);
    expect(h.memberLine).toBe(false);
  });

  it('an ordinary circle keeps the circle head', () => {
    const h = circleViewHead(club, t, tabs);
    expect(h.back).toEqual({ to: 'circles', place: 'Circles', text: `${BACK_MARK} Circles` });
    expect(h.title).toBe('Club Zuid');
    expect(h.tabs).toEqual(tabs);
    expect(h.menu).toBe(true);
    expect(h.memberLine).toBe(true);
  });

  it('web paints the help circle as a contact: "‹ Contacts", its name, no tabs, no member count, no "⋯"', () => {
    const el = mount();
    renderCircleView(el, { circle: help, rows: [], t, tabs, activeTab: 'conversation', more, onBack: () => {} });
    expect(el.querySelector('.circle-view__back').textContent).toBe(`${BACK_MARK} Contacts`);
    expect(el.querySelector('.circle-view__title').textContent).toBe('Onderling');
    expect(el.querySelector('.circle-view__tabs')).toBeNull();
    expect(el.querySelector('.circle-view__meta')).toBeNull();
    expect(el.querySelector('.circle-view__more')).toBeNull();
  });

  it('web keeps an ordinary circle\'s page: "‹ Circles", its tabs, its member count, its "⋯"', () => {
    const el = mount();
    renderCircleView(el, { circle: club, rows: [], t, tabs, activeTab: 'conversation', more, onBack: () => {} });
    expect(el.querySelector('.circle-view__back').textContent).toBe(`${BACK_MARK} Circles`);
    expect(el.querySelector('.circle-view__tabs')).not.toBeNull();
    expect(el.querySelector('.circle-view__meta')).not.toBeNull();
    expect(el.querySelector('.circle-view__more')).not.toBeNull();
  });
});
