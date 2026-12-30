// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * Vandaag's "+" sheet makes things: a button beside the free line reads it (Enter does too), each own act carries its
 * ☆ inside its own row, "Klaar" is the way out (not one of the acts), and Share my card / Scan are not here — they live
 * on Mij.
 * @vitest-environment happy-dom
 */
import { describe, it, expect } from 'vitest';
import { renderVandaagPlus } from '../web/v2/vandaagPlus.js';
import { sectionsOf } from '../src/v2/screenSections.js';

const t = (k) => k;

describe('the "+" sheet', () => {
  it('opens on the kept conversation above the line: each turn marked as yours or the assistant\'s, and Forget empties it', () => {
    let forgot = 0;
    const el = renderVandaagPlus(document.createElement('div'), {
      t, onRead: () => {}, onForget: () => { forgot += 1; },
      turns: [{ who: 'you', text: 'zet melk op de boodschappen' }, { who: 'assistant', text: '✓ melk staat op Boodschappen' }],
    });
    const thread = el.querySelector('[data-section="plus-thread"] .circle-vandaag-plus__thread');
    expect(thread?.getAttribute('aria-label')).toBe('circle.vandaag.plus_thread');
    const turns = [...thread.querySelectorAll('.circle-vandaag-plus__turn')];
    expect(turns.map((x) => x.textContent)).toEqual(['zet melk op de boodschappen', '✓ melk staat op Boodschappen']);
    expect(turns[0].classList.contains('circle-vandaag-plus__turn--you')).toBe(true);
    expect(turns[1].classList.contains('circle-vandaag-plus__turn--assistant')).toBe(true);
    // the thread sits above the line it continues
    const sections = [...el.querySelectorAll('[data-section]')].map((x) => x.dataset.section);
    expect(sections.indexOf('plus-thread')).toBeLessThan(sections.indexOf('plus-line'));
    el.querySelector('.circle-vandaag-plus__forget').click();
    expect(forgot).toBe(1);
  });

  it('suggests what can be typed here as the person types; a tap puts the line in, to finish', () => {
    const pool = ['nieuwe taak: lamp vervangen', 'zet melk op de boodschappen'];
    const el = renderVandaagPlus(document.body.appendChild(document.createElement('div')), {
      t, onRead: () => {}, suggestFor: (v) => pool.filter((x) => v.length >= 2 && x.startsWith(v)),
    });
    const li = el.querySelector('.circle-vandaag-plus__line');
    expect(el.querySelectorAll('.circle-vandaag-plus__suggestion')).toHaveLength(0);
    li.value = 'nieuwe';
    li.dispatchEvent(new Event('input'));
    const shown = [...el.querySelectorAll('.circle-vandaag-plus__suggestion')];
    expect(shown.map((b) => b.textContent)).toEqual(['nieuwe taak: lamp vervangen']);
    shown[0].click();
    expect(li.value).toBe('nieuwe taak: lamp vervangen');
  });

  it('no suggestions while an act\'s form is open (the line only shows what was said)', () => {
    const el = renderVandaagPlus(document.createElement('div'), { t, onRead: () => {}, actId: 'household.note', suggestFor: () => ['x y'] });
    expect(el.querySelector('.circle-vandaag-plus__suggest')).toBeNull();
  });

  it('no conversation yet: no thread and no Forget', () => {
    const el = renderVandaagPlus(document.createElement('div'), { t, onRead: () => {}, onForget: () => {} });
    expect(el.querySelector('.circle-vandaag-plus__thread')).toBeNull();
    expect(el.querySelector('.circle-vandaag-plus__forget')).toBeNull();
  });

  it('the free line has a button that reads it', () => {
    const read = [];
    const el = renderVandaagPlus(document.body.appendChild(document.createElement('div')), { t, onRead: (v) => read.push(v) });
    el.querySelector('.circle-vandaag-plus__line').value = 'notitie: melk';
    const go = el.querySelector('.circle-vandaag-plus__read');
    expect(go?.textContent).toBe('circle.vandaag.plus_line_read');
    go.click();
    expect(read).toEqual(['notitie: melk']);
  });

  it('each act and its ☆ share one row; the way out is not styled as an act', () => {
    const el = renderVandaagPlus(document.createElement('div'), { t, onTogglePin: () => {} });
    const rows = [...el.querySelectorAll('.circle-vandaag-plus__act-row')];
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      expect(r.querySelector('.circle-vandaag-plus__act')).toBeTruthy();
      expect(r.querySelector('.circle-vandaag-plus__pin')?.getAttribute('aria-label')).toBe('circle.vandaag.pin');
    }
    expect(el.querySelector('.circle-vandaag-plus__close').className).toMatch(/cc-btn--ghost/);
  });

  it('holds no Share my card / Scan: the "+" makes things, the Me actions live on Mij', () => {
    expect(sectionsOf('plusSheet').map((s) => s.id)).not.toContain('plus-me');
    const el = renderVandaagPlus(document.createElement('div'), { t, meActions: [{ id: 'share-contact', labelKey: 'x' }], onMeAction: () => {} });
    expect(el.querySelector('[data-me]')).toBe(null);
  });
});

// THE LINE DOES NOT TAKE THE FORM'S TYPING. A walk typed an appointment into the form while the keyboard moved the sheet,
// and the text landed in "Say what you want" above it as well. With a form open the line shows what was said, read-only,
// so focus and typing stay in the form; both shells.
describe('the free line while a form is open', () => {
  it('is read-only on web once an act is picked, and editable before', () => {
    const before = renderVandaagPlus(document.createElement('div'), { t, onRead: () => {} });
    expect(before.querySelector('.circle-vandaag-plus__line').readOnly).toBe(false);
    const open = renderVandaagPlus(document.createElement('div'), { t, onRead: () => {}, actId: 'calendar.calendar-event', line: 'koffie vrijdag 14:00' });
    const li = open.querySelector('.circle-vandaag-plus__line');
    expect(open.querySelector('.circle-vandaag-plus__form')).toBeTruthy();
    expect(li.readOnly).toBe(true);
    expect(li.tabIndex).toBe(-1);
    expect(li.value).toBe('koffie vrijdag 14:00');
  });
  it('is not editable on mobile once an act is picked', async () => {
    const fs = await import('node:fs'); const path = await import('node:path');
    const src = fs.readFileSync(path.join(process.cwd(), '../basis-mobile/src/screens/v2/VandaagPlusModal.js'), 'utf8');
    const line = src.slice(src.indexOf('testID="vandaag-plus-line"') - 400, src.indexOf('testID="vandaag-plus-line"'));
    expect(line).toMatch(/editable=\{!act\}/);
  });
});

describe('a connected program\'s card in the "+"', () => {
  it('a waiting card has Yes and No that answer it; a closed card has none', () => {
    const answered = [];
    const ask = { who: 'assistant', text: "'app' wil: iets toevoegen. Doen? (verzoek AB12)", held: { id: 'AB12', asker: 'PROG', person: 'default' } };
    const el = renderVandaagPlus(document.createElement('div'), { t, onRead: () => {}, turns: [ask], onHeldAnswer: (held, yes) => answered.push([held.id, yes]) });
    const yes = el.querySelector('.circle-vandaag-plus__held-yes');
    expect(yes?.textContent).toBe('circle.mydata.connection_yes_yes');
    expect(el.querySelector('.circle-vandaag-plus__held-no')?.textContent).toBe('circle.mydata.connection_yes_no');
    yes.click();
    expect(answered).toEqual([['AB12', true]]);
    const shut = { who: 'assistant', text: 'Gedaan', held: { id: 'AB12', asker: 'PROG', outcome: 'done' } };
    const after = renderVandaagPlus(document.createElement('div'), { t, onRead: () => {}, turns: [ask, shut], onHeldAnswer: () => {} });
    expect(after.querySelector('.circle-vandaag-plus__held-yes')).toBeNull();
  });
});
