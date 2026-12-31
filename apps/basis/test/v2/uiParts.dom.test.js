// @vitest-environment happy-dom
// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * THE SHARED PARTS (src/v2/uiParts.js): what each part is, said once, and web's paint of it (web/v2/uiParts.js). The
 * phone reads the same declaration (partStyles.js, basis-mobile test/uiPartsParity.test.js).
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { BUTTON_VARIANTS } from '../../src/v2/buttonVariants.js';
import {
  BUTTON_LOOK, WINDOW_CLOSES_BY, WINDOW_SWIPE_CLOSE_PX, swipeCloses, headerParts, ROW_OPENS_MARK,
  SHORT_CHOICE_MAX, SHORT_CHOICE_LOOK, isShortChoice,
} from '../../src/v2/uiParts.js';
import { paintHeader, paintTabHead, openWindow, sectionLabel, openRow, emptyLine, shortChoice, openMenu, askTextWindow } from '../../web/v2/uiParts.js';

const css = readFileSync(resolve(__dirname, '../../web/v2/circle.css'), 'utf8');
const rule = (sel) => {
  const i = css.indexOf(`${sel} {`);
  return i < 0 ? '' : css.slice(i, css.indexOf('}', i));
};

describe('the button look, one declaration', () => {
  it('names a look for every button kind, and only theme colours', () => {
    expect(Object.keys(BUTTON_LOOK).filter((k) => k !== 'shape').sort()).toEqual([...BUTTON_VARIANTS].sort());
    for (const v of BUTTON_VARIANTS) for (const c of Object.values(BUTTON_LOOK[v])) if (c) expect(c).toMatch(/^[a-z][A-Za-z]+$/);
  });
  it('the primary is the theme accent, round, on web: not the terracotta text colour', () => {
    expect(BUTTON_LOOK.primary.bg).toBe('accent');
    expect(BUTTON_LOOK.shape).toBe('pill');
    const primary = css.slice(css.indexOf('.cc-btn--primary,'), css.indexOf('}', css.indexOf('.cc-btn--primary,')));
    expect(primary).toMatch(/background: var\(--accent\);/);
    expect(rule('.cc-wizard-btn')).toMatch(/border-radius: 999px/);
  });
});

describe('the window closes four ways, and a swipe is decided once', () => {
  it('a swipe down far enough, or a quick flick, closes; up never', () => {
    expect(swipeCloses({ dy: WINDOW_SWIPE_CLOSE_PX })).toBe(true);
    expect(swipeCloses({ dy: WINDOW_SWIPE_CLOSE_PX - 1, vy: 0.1 })).toBe(false);
    expect(swipeCloses({ dy: 30, vy: 2 })).toBe(true);
    expect(swipeCloses({ dy: 5, vy: 5 })).toBe(false);
    expect(swipeCloses({ dy: -200, vy: -3 })).toBe(false);
  });
  it('web: ✕, a click outside, Escape and a swipe down each close it once, and its layer goes', () => {
    expect(WINDOW_CLOSES_BY).toEqual(['close-mark', 'outside', 'back', 'swipe-down']);
    const ways = {
      'close-mark': (w) => w.closeButton.click(),
      outside: (w) => w.layer.dispatchEvent(new MouseEvent('click', { bubbles: true })),
      back: () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
      'swipe-down': (w) => {
        const touch = (type, y) => { const e = new Event(type, { bubbles: true }); e[type === 'touchstart' ? 'touches' : 'changedTouches'] = [{ clientY: y }]; w.sheet.dispatchEvent(e); };
        touch('touchstart', 10); touch('touchend', 10 + WINDOW_SWIPE_CLOSE_PX + 5);
      },
    };
    for (const how of WINDOW_CLOSES_BY) {
      const onClose = vi.fn();
      const w = openWindow({ title: 'Add', onClose, t: (k) => k });
      ways[how](w);
      ways[how](w);
      expect(onClose, how).toHaveBeenCalledTimes(1);
      expect(document.body.contains(w.layer), how).toBe(false);
    }
  });
  it('web: the title left, ✕ right with its spoken words, the primary button last; a click inside does not close', () => {
    const onClose = vi.fn();
    const go = document.createElement('button');
    go.className = 'cc-btn cc-btn--primary';
    const w = openWindow({ title: 'Add a contact', body: document.createElement('input'), actions: [go], onClose, t: (k) => `t:${k}` });
    const head = w.sheet.querySelector('.cc-window__head');
    expect(head.firstChild.textContent).toBe('Add a contact');
    expect(head.lastChild.getAttribute('aria-label')).toBe('t:circle.window.close');
    expect(w.sheet.lastChild.lastChild).toBe(go);
    w.sheet.querySelector('input').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onClose).not.toHaveBeenCalled();
    w.close();
  });
});

describe('the header, label, row and empty line', () => {
  it('the header: a named back link, one title, at most one button; an empty part is not painted', () => {
    const onBack = vi.fn(); const onPress = vi.fn();
    const h = paintHeader({ back: { label: 'Circles', onBack }, title: 'Family', button: { label: 'Add', onPress } });
    expect(h.querySelector('.cc-header__back').textContent).toBe('‹ Circles');
    expect(h.querySelectorAll('h1').length).toBe(1);
    h.querySelector('.cc-header__button').click();
    h.querySelector('.cc-header__back').click();
    expect([onBack.mock.calls.length, onPress.mock.calls.length]).toEqual([1, 1]);
    expect(h.querySelector('.cc-header__button').className).toMatch(/cc-btn--primary/);
    expect(headerParts({ back: { label: '' , onBack }, title: 'x', button: { label: 'Go' } })).toEqual({ back: null, title: 'x', button: null });
  });
  it('a row ends in ›; a label and an empty line are grey, the empty one upright', () => {
    const onOpen = vi.fn();
    const r = openRow({ label: 'Report a problem', sub: 'Copies the log', onOpen });
    expect(r.lastChild.textContent).toBe(ROW_OPENS_MARK);
    r.click();
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(sectionLabel('Devices').className).toBe('cc-label');
    expect(emptyLine('No contacts yet').className).toBe('cc-empty');
    expect(rule('.cc-label')).toMatch(/text-transform: uppercase/);
    expect(rule('.cc-empty')).toMatch(/font-style: normal/);
  });
});

describe('the fold', () => {
  it('web paints its line from the fold look, in the theme tokens', () => {
    expect(rule('.cc-fold__head')).toMatch(/font-size: var\(--fold-head-size\)/);
    expect(rule('.cc-fold__head')).toMatch(/font-weight: var\(--fold-head-weight\)/);
    expect(rule('.cc-fold__body')).toMatch(/padding-left: var\(--fold-body-pad-x\)/);
  });
});

describe('the page header', () => {
  it('web paints the way back in the small grey, regular weight (as the phone), though it is a button', () => {
    expect(rule('.cc-header__back')).toMatch(/font-weight: var\(--page-header-back-weight\)/);
    expect(rule('.cc-header__back')).toMatch(/color: var\(--page-header-back-fg\)/);
  });
});

describe('the fifth part: a short choice among a few', () => {
  const opts = (n) => Array.from({ length: n }, (_, i) => ({ value: i, label: `o${i}` }));
  it('is two to four options; a longer choice is a list', () => {
    expect(SHORT_CHOICE_MAX).toBe(4);
    expect([1, 2, 4, 5].map((n) => isShortChoice(opts(n)))).toEqual([false, true, true, false]);
    expect(shortChoice({ options: opts(5), value: 0 })).toBe(null);
  });
  it('web: round shapes, the chosen one filled and checked; a tap on another reports it, on the chosen one nothing', () => {
    const onPick = vi.fn();
    const box = shortChoice({ options: opts(3), value: 1, label: 'How many', onPick });
    expect(box.getAttribute('role')).toBe('radiogroup');
    expect(box.getAttribute('aria-label')).toBe('How many');
    const ones = [...box.querySelectorAll('.cc-pick__one')];
    expect(ones.map((o) => o.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false']);
    ones[1].click();
    expect(onPick).not.toHaveBeenCalled();
    ones[2].click();
    expect(onPick).toHaveBeenCalledWith(2);
  });
  it('circle.css paints the look the shared file names: equal parts in one outline, the app\'s letter, the chosen one in the primary\'s colours', () => {
    expect(SHORT_CHOICE_LOOK.on).toMatchObject({ bg: BUTTON_LOOK.primary.bg, fg: BUTTON_LOOK.primary.fg });
    expect(rule('.cc-pick')).toMatch(/flex-wrap: nowrap/);
    expect(rule('.cc-pick')).toMatch(/border: 1px solid var\(--pick-box-border\)/);
    expect(rule('.cc-pick__one')).toMatch(/flex: 1 1 0/);
    expect(rule('.cc-pick__one')).toMatch(/font-family: var\(--font-sans\)/);
    expect(rule('.cc-pick__one')).not.toMatch(/\d+px/);
    expect(rule('.cc-pick__one[aria-checked="true"]')).toMatch(/background: var\(--pick-on-bg\); color: var\(--pick-on-fg\)/);
  });
});

describe('the parts hold no colour of their own: a new palette is one change to theme.js', () => {
  it("no colour value in the parts' CSS or in web's parts", () => {
    const parts = css.slice(css.indexOf('the shared parts (src/v2/uiParts.js'));
    expect(parts.length).toBeGreaterThan(100);
    expect(parts).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
    expect(readFileSync(resolve(__dirname, '../../web/v2/uiParts.js'), 'utf8')).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
  });
});

describe('a menu: the window with rows in it (web)', () => {
  it('a row opens (›), destroys (danger), waits grey saying why, or has its own "Pin to +"; a tap closes the window first', () => {
    const go = vi.fn(); const pin = vi.fn(); const leave = vi.fn();
    const win = openMenu({ title: 'Club Zuid', className: 'test-menu', rows: [
      { label: 'Circle settings', opens: true, onPress: go, dataset: { action: 'settings' } },
      { label: 'Admin', opens: true, disabled: true, reason: 'Still reading who the admins are', onPress: go, dataset: { action: 'admin' } },
      { label: 'Appointment', onPress: go, pin: { label: 'Pin to +', onPin: pin }, dataset: { action: 'time' } },
      { label: 'Leave circle', danger: true, onPress: leave, dataset: { action: 'leave' } },
    ] });
    const at = (a) => win.sheet.querySelector(`.cc-menu__row[data-action="${a}"]`);
    expect(win.sheet.querySelector('.cc-window__title').textContent).toBe('Club Zuid');
    expect(at('settings').querySelector('.cc-row__mark').textContent).toBe('›');
    expect(at('time').querySelector('.cc-row__mark')).toBeNull();
    expect(at('admin').disabled).toBe(true);
    expect(at('admin').querySelector('.cc-row__sub').textContent).toBe('Still reading who the admins are');
    expect(at('admin').parentElement.classList.contains('cc-row--off')).toBe(true);
    expect(at('leave').parentElement.classList.contains('cc-row--danger')).toBe(true);
    const pinBtn = win.sheet.querySelector('.cc-menu__pin');
    expect(pinBtn.textContent).toBe('Pin to +');
    expect(pinBtn.classList.contains('cc-btn--ghost')).toBe(true);
    pinBtn.click();
    expect(pin).toHaveBeenCalledTimes(1);
    expect(document.querySelector('.test-menu')).toBeNull();
  });

  it('the danger and grey rows read theme colours only', () => {
    expect(rule('.cc-row--danger .cc-row__label')).toMatch(/var\(--danger\)/);
    expect(rule('.cc-row--off .cc-row__label')).toMatch(/var\(--ink-soft\)/);
  });
});

describe('the window asking for a line of text (in place of the browser prompt)', () => {
  const t = (k) => k;
  it('its primary button answers what was typed; an empty field sends nothing and stays', async () => {
    const asked = askTextWindow({ title: 'Answer', placeholder: 'Your answer', sendLabel: 'Send answer', t });
    const sheet = document.querySelector('.cc-window__sheet');
    expect(sheet.querySelector('.cc-window__title').textContent).toBe('Answer');
    const send = sheet.querySelector('.cc-ask-text__send');
    expect(send.className).toMatch(/cc-btn--primary/);
    send.click();
    expect(document.querySelector('.cc-window__sheet'), 'nothing typed: still open').not.toBe(null);
    sheet.querySelector('.cc-ask-text__field').value = '  bij de bakker  ';
    send.click();
    await expect(asked).resolves.toBe('bij de bakker');
    expect(document.querySelector('.cc-window__sheet')).toBe(null);
  });
  it('its ✕ answers null: nothing is sent', async () => {
    const asked = askTextWindow({ title: 'Answer', sendLabel: 'Send', t });
    document.querySelector('.cc-window__close').click();
    await expect(asked).resolves.toBeNull();
    expect(document.querySelector('.cc-window__sheet')).toBe(null);
  });
});

describe('the tab head (web paint)', () => {
  it('paints the title and one quiet button on one line, keeps the tab\'s hooks, hangs the rest under the line', () => {
    const onPress = vi.fn();
    const below = document.createElement('input');
    const head = paintTabHead({ title: 'Your circles', button: { label: '+ Add', onPress, variant: 'primary' }, below: [below] },
      { hooks: { head: 'cc-list-head', title: 'circle-launcher__title', button: 'circle-launcher__add' } });
    expect(head.classList.contains('cc-tab-head')).toBe(true);
    expect(head.classList.contains('cc-list-head')).toBe(true);
    const row = head.querySelector('.cc-tab-head__row');
    expect(row.querySelector('h1.cc-tab-head__title.circle-launcher__title').textContent).toBe('Your circles');
    const b = row.querySelector('button.cc-tab-head__button.circle-launcher__add');
    expect(b.className).toContain('cc-btn--quiet');   // always quiet, whatever the caller asks
    b.click();
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(head.lastChild).toBe(below);
    expect(paintTabHead({ title: 'Today' }).querySelector('.cc-tab-head__button')).toBe(null);
  });
  it('its line has the buttons\' height and keeps their room free, from the shared tokens only', () => {
    const r = rule('.cc-tab-head__row');
    expect(r).toContain('min-height: var(--tab-head-box-height)');
    expect(r).toContain('padding-right: var(--tab-head-box-reserve)');
  });
});
