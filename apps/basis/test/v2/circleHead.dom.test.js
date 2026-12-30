// @vitest-environment happy-dom
/**
 * A CIRCLE'S HEAD (the all-tabs pass, a circle, first half): the back link "‹ Circles" above the title, the "⋯" beside
 * the title, the tabs under it in ordinary letters ("Chat", not "Conversation"), scrolling sideways when they do not
 * fit; a screen inside the circle goes back to the circle and names it. Web paint here; the phone's twin is read in
 * basis-mobile's circleHeadPhone test.
 */
// @reads-source: the locale files and circle.css are read as text (the words and the tab row's rule)
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { renderCircleView } from '../../web/v2/circleView.js';
import { paintTabs } from '../../web/v2/uiParts.js';
import { circleHeadBack, backToCircle, CIRCLE_HEAD_BACK } from '../../src/v2/circleHead.js';
import { CIRCLE_TABS_LOOK, BACK_MARK } from '../../src/v2/uiParts.js';
import { buildCircleTabs } from '../../src/v2/circleTabs.js';
import { basisManifest } from '../../manifest.js';

const en = JSON.parse(readFileSync(path.join(process.cwd(), 'src/locales/circle.en.json'), 'utf8'));
const nl = JSON.parse(readFileSync(path.join(process.cwd(), 'src/locales/circle.nl.json'), 'utf8'));
const word = (j, key) => key.replace(/^circle\./, '').split('.').reduce((o, k) => o?.[k], j)?.text;
const tEn = (key) => word(en, key) ?? key;

function mount() { const el = document.createElement('div'); document.body.appendChild(el); return el; }
const circle = { id: 'g1', name: 'Club Zuid', memberCount: 3 };
const fiveTabs = buildCircleTabs({ features: { chat: true, noticeboard: true, lists: true, tasks: true, memberDirectory: true } }, tEn);

describe('a circle\'s head', () => {
  it('the circle\'s back goes to the circle list and says its tab\'s word; a screen inside goes back to the circle by name', () => {
    expect(circleHeadBack(tEn)).toEqual({ to: 'circles', place: 'Circles', text: `${BACK_MARK} Circles` });
    expect(backToCircle(circle)).toEqual({ to: 'circle', place: 'Club Zuid', text: '‹ Club Zuid' });
    expect(backToCircle({ id: 'g7' }).place).toBe('g7');
    // the manifest's back action says the same word (one key, both read it)
    expect(basisManifest.actions.find((a) => a.id === 'back').labelKey).toBe(CIRCLE_HEAD_BACK.labelKey);
  });

  it('the first tab is "Chat" in both languages, on a circle and on Nearby; the tab word "Noticeboard" stays', () => {
    expect(word(en, 'circle.tabs.conversation')).toBe('Chat');
    expect(word(nl, 'circle.tabs.conversation')).toBe('Chat');
    expect(word(en, 'circle.nearbyScreen.tab_conversation')).toBe('Chat');
    expect(word(nl, 'circle.nearbyScreen.tab_conversation')).toBe('Chat');
    expect(fiveTabs.map((x) => x.label)).toEqual(['Chat', 'Noticeboard', 'Tasks', 'Lists', 'Members']);
    expect(CIRCLE_TABS_LOOK).toMatchObject({ upper: false, lines: 1, shrink: false, overflow: 'scroll-sideways' });
  });

  it('web paints the header part: "‹ Circles" above, the title with the "⋯" beside it, then the tabs under the title', () => {
    const el = mount();
    let back = 0;
    renderCircleView(el, { circle, rows: [], tabs: fiveTabs, activeTab: 'conversation', t: tEn, onBack: () => { back += 1; }, more: { settings: () => {} } });
    const head = el.querySelector('.cc-header');
    expect(head).not.toBeNull();
    const backBtn = head.querySelector('.cc-header__back');
    expect(backBtn.textContent).toBe('‹ Circles');
    backBtn.click();
    expect(back).toBe(1);
    const row = head.querySelector('.cc-header__row');
    expect(row.querySelector('.cc-header__title').textContent).toBe('Club Zuid');
    const more = row.querySelector('.cc-header__button');
    expect(more.textContent).toBe('⋯');
    expect(more.getAttribute('aria-label')).toBe(tEn('circle.view.more'));
    // the tabs come right after the head (the member count between), in the shared look's class
    const tabs = el.querySelector('.circle-view__tabs');
    expect(tabs.classList.contains('cc-tabs')).toBe(true);
    expect([...tabs.querySelectorAll('.circle-view__tab')].map((b) => b.textContent)).toEqual(['Chat', 'Noticeboard', 'Tasks', 'Lists', 'Members']);
    expect(head.compareDocumentPosition(tabs) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('the tab row\'s rule: ordinary letters, one line, never shrunk, sideways scroll', () => {
    const css = readFileSync(path.join(process.cwd(), 'web/v2/circle.css'), 'utf8');
    const rule = (sel) => (css.match(new RegExp(`(^|\\n)${sel.replace(/[.]/g, '\\.')}\\s*\\{([^}]*)\\}`)) ?? [])[2] ?? '';
    expect(rule('.cc-tabs')).toMatch(/overflow-x:\s*auto/);
    expect(rule('.cc-tabs')).toMatch(/flex-wrap:\s*nowrap/);
    expect(rule('.cc-tabs__tab')).toMatch(/white-space:\s*nowrap/);
    expect(rule('.cc-tabs__tab')).toMatch(/flex:\s*1 0 auto/);
    expect(css).not.toMatch(/\.circle-view__tab\s*\{[^}]*text-transform:\s*uppercase/);
  });

  it('the tabs part: the open tab marked, a tap on any tab (the open one too) calls onTab with its id', () => {
    const got = [];
    const row = paintTabs({ tabs: [{ id: 'conversation', label: 'Chat' }, { id: 'lists', label: 'Lists' }], active: 'lists', label: 'Tabs', onTab: (id) => got.push(id) });
    expect(row.getAttribute('aria-label')).toBe('Tabs');
    const [chat, lists] = row.querySelectorAll('.cc-tabs__tab');
    expect(lists.classList.contains('is-active')).toBe(true);
    expect(chat.classList.contains('is-active')).toBe(false);
    chat.click(); lists.click();
    expect(got).toEqual(['conversation', 'lists']);
  });
});
