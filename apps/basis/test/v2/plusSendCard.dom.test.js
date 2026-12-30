// @vitest-environment happy-dom
/** The question before sensitive text goes to a company's model, as the web sheet paints it. */
import { describe, it, expect, vi } from 'vitest';
import { renderVandaagPlus } from '../../web/v2/vandaagPlus.js';

const t = (k, v) => (v ? `${k} ${Object.values(v).join(' | ')}` : k);
const card = { line: 'x', kinds: ['iban'], host: 'model.example', found: [{ kind: 'iban', value: 'NL91 ABNA 0417 1643 00' }] };

describe('the card before sending', () => {
  it('names the host, the value and what it looks like, and says what the check cannot do', () => {
    const el = document.createElement('div');
    renderVandaagPlus(el, { t, lang: 'en', sendCard: card });
    const text = el.querySelector('.circle-vandaag-plus__send').textContent;
    expect(text).toContain('model.example');
    expect(text).toContain('NL91 ABNA 0417 1643 00 | circle.vandaag.plus_send_kind_iban');
    expect(text).toContain('circle.vandaag.plus_send_limit');
  });

  it('three answers; the box goes with the one pressed', () => {
    const el = document.createElement('div');
    const onSendAnswer = vi.fn();
    renderVandaagPlus(el, { t, lang: 'en', sendCard: card, onSendAnswer });
    const buttons = [...el.querySelectorAll('.circle-vandaag-plus__send-answer')];
    expect(buttons.map((b) => b.dataset.how)).toEqual(['without', 'written', 'no']);
    el.querySelector('.circle-vandaag-plus__send-remember').checked = true;
    buttons[0].click();
    expect(onSendAnswer).toHaveBeenCalledWith({ how: 'without', remember: true });
  });

  it('no card, nothing painted', () => {
    const el = document.createElement('div');
    renderVandaagPlus(el, { t, lang: 'en' });
    expect(el.querySelector('.circle-vandaag-plus__send')).toBeNull();
  });
});
