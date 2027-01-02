// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * THE FORM A "+" ENTRY OPENS (web: the docked page panel), as a person meets it (the attachment-menu walk, 2027-01-02):
 * no line with the op's programme name above the fields ("Vul in embed-time:"), each label above its field (the v2
 * stylesheet stacks them; without a rule of its own the label and the field ran on in one line), and the panel closes
 * on Escape and when the person switches tab, instead of staying open over the Noticeboard.
 *
 * @vitest-environment happy-dom
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildFormSpec } from '../../src/forms/buildFormSpec.js';
import { renderForm } from '../../src/web/domForm.js';
import { openPagePanel, closePagePanel } from '../../src/web/pagePanel.js';

const t = (key, params) => (params?.opId ? `${key}:${params.opId}` : key);
const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

const appointment = {
  id: 'embed-time',
  params: [{ name: 'title', kind: 'string', required: true, labelKey: 'x.what' }, { name: 'when', kind: 'date', required: true, labelKey: 'x.when' }],
  surfaces: { page: { kind: 'side-panel', title: 'Appointment' } },
};

describe('the form names no op', () => {
  it('no heading carries the op id', () => {
    const spec = buildFormSpec({ opParams: appointment.params, missing: [], prefilledArgs: {}, opId: 'embed-time', appOrigin: 'basis' });
    const el = renderForm(spec, { doc: document, onSubmit: () => {}, onCancel: () => {}, t });
    expect(el.textContent).not.toContain('embed-time');
    expect(el.querySelector('.cc-form-heading')).toBeNull();
  });
});

describe('the panel closes the ways a window closes', () => {
  let container;
  beforeEach(() => { document.body.innerHTML = ''; container = document.createElement('aside'); document.body.appendChild(container); });
  const open = () => {
    let closed = 0;
    openPagePanel({ container, doc: document, op: appointment, appOrigin: 'basis', callSkill: async () => ({ ok: true }), onClose: () => { closed += 1; }, t });
    return () => closed;
  };

  it('Escape closes it, once', () => {
    const closed = open();
    expect(container.hidden).toBe(false);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(container.hidden).toBe(true);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(closed()).toBe(1);
  });

  it('closePagePanel closes what is open (a tab switch calls it), and is quiet when nothing is', () => {
    const closed = open();
    closePagePanel(container);
    expect(container.hidden).toBe(true);
    closePagePanel(container);
    expect(closed()).toBe(1);
  });

  it('the circle view closes an open "+" form when the person switches tab', () => {
    const src = read('../../web/v2/circleApp.js');
    const onTab = src.slice(src.indexOf('onTab: (tapped) => {'), src.indexOf('onScreenAction: (featureKey) => {'));
    expect(onTab).toMatch(/if \(switched\) closePagePanel\(/);
  });
});

describe('labels stand above their fields in the v2 stylesheet', () => {
  it('circle.css stacks a form field', () => {
    const css = read('../../web/v2/circle.css');
    expect(css).toMatch(/\.cc-form-field\s*\{[^}]*flex-direction:\s*column/);
  });
});
