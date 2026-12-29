// @vitest-environment happy-dom
/**
 * "Remove everything from this device" on the web settings: the button opens the confirm (what goes, what stays), "keep
 * it" closes it and nothing is called, "remove everything" calls the op once; a refusal is said where the button is.
 * Without the callback (a composition that hands none) the section is not painted.
 */
import { describe, it, expect, vi } from 'vitest';
import { renderCircleMyData } from '../../web/v2/circleMyData.js';

const t = (k) => k;
const mount = () => { const el = document.createElement('div'); document.body.appendChild(el); return el; };
const render = (onRemoveEverything) => renderCircleMyData(mount(), { t, onRemoveEverything, only: ['remove-everything'] });
const flush = () => new Promise((r) => { setTimeout(r, 0); });

describe('remove everything from this device (web settings)', () => {
  it('the button opens the confirm; keep it closes it and calls nothing', () => {
    const op = vi.fn(async () => ({ ok: true, reloadRequired: true }));
    const el = render(op);
    const sec = el.querySelector('[data-testid="mydata-remove-everything"]');
    expect(sec.textContent).toContain('circle.remove_everything.lede');
    sec.querySelector('.cc-mydata__remove-open').click();
    const ask = sec.querySelector('.cc-mydata__remove-confirm');
    expect(ask.textContent).toContain('circle.remove_everything.confirm_title');
    expect(ask.textContent).toContain('circle.remove_everything.confirm_body');
    ask.querySelector('.cc-mydata__remove-no').click();
    expect(sec.querySelector('.cc-mydata__remove-confirm')).toBeNull();
    expect(sec.querySelector('.cc-mydata__remove-open').hidden).toBe(false);
    expect(op).not.toHaveBeenCalled();
  });

  it('remove everything calls the op once; a refusal is said', async () => {
    const op = vi.fn(async () => ({ ok: false, code: 'not-here', error: 'not here' }));
    const el = render(op);
    el.querySelector('.cc-mydata__remove-open').click();
    el.querySelector('.cc-mydata__remove-yes').click();
    await flush();
    expect(op).toHaveBeenCalledTimes(1);
    expect(el.querySelector('.cc-mydata__remove-said').textContent).toBe('not here');
    expect(el.querySelector('.cc-mydata__remove-yes').disabled).toBe(false);
  });

  it('without the callback the section is not painted', () => {
    const el = render(null);
    expect(el.querySelector('[data-testid="mydata-remove-everything"]')).toBeNull();
  });
});
