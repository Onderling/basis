// @vitest-environment happy-dom
/**
 * A person types the circle's name while their profile is still loading. What the load brings (the "your name" field,
 * the persona picker) is added beside the field in use; that field is never replaced, or the caret is gone and the
 * next keys land nowhere.
 */
import { describe, it, expect, vi } from 'vitest';
import { renderCreateGroupWizard } from '../../src/web/wizards/createGroupWizard.js';

const PERSONAS = { items: [
  { agentId: 'default', name: 'Anna', role: 'profile' },
  { agentId: 'street', name: 'Street', role: 'profile' },
] };

function boot({ handle = '' } = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const land = {};
  const profile = new Promise((r) => { land.profile = () => r({ entry: { handle } }); });
  const personas = new Promise((r) => { land.personas = () => r(PERSONAS); });
  const callSkill = vi.fn((app, op) => {
    if (op === 'getMyProfile') return profile;
    if (op === 'listAgents') return personas;
    return Promise.resolve({});
  });
  renderCreateGroupWizard({ container: el, doc: document, callSkill, onClose: vi.fn(), onDispatched: vi.fn(), getMyPeerAddr: () => 'k' });
  return { el, land };
}
const nameField = (el) => el.querySelector('input.cc-wizard-input');
const type = (input, v) => { input.value = v; input.dispatchEvent(new Event('input')); };
const next = (el) => el.querySelector('button[data-cc-validate=identityOk]');
const handleField = (el) => el.querySelector('.cc-wizard-handle-input');
const personaPicker = (el) => el.querySelector('[data-testid=create-founder-persona]');

describe('create wizard: typing while the profile loads', () => {
  it('the profile lands mid-word: the same name field, still focused, and the rest of the word arrives', async () => {
    const { el, land } = boot();
    const field = nameField(el);
    field.focus();
    type(field, 'De str');
    land.profile();
    await vi.waitFor(() => expect(handleField(el)).toBeTruthy());
    expect(nameField(el) === field, 'the field in use was replaced').toBe(true);
    expect(document.activeElement === field, 'the caret left the field').toBe(true);
    type(field, 'De straat');
    el.querySelector('input[type=radio][value=household]').click();   // a pick redraws the step from its state
    expect(nameField(el).value).toBe('De straat');
  });

  it('the personas land mid-word: the same', async () => {
    const { el, land } = boot({ handle: 'anna' });
    const field = nameField(el);
    field.focus();
    type(field, 'De str');
    land.personas();
    await vi.waitFor(() => expect(personaPicker(el)).toBeTruthy());
    expect(nameField(el) === field, 'the field in use was replaced').toBe(true);
    expect(document.activeElement === field).toBe(true);
  });

  it('what lands late stands where a redraw puts it, once, and Next asks for the name it brought', async () => {
    const { el, land } = boot();
    type(nameField(el), 'De straat');
    el.querySelector('input[type=radio][value=household]').click();
    expect(next(el).disabled).toBe(false);
    land.profile();
    land.personas();
    await vi.waitFor(() => { expect(handleField(el)).toBeTruthy(); expect(personaPicker(el)).toBeTruthy(); });
    expect(next(el).disabled, 'the founder still has no name').toBe(true);
    const landed = el.innerHTML.replace(/ disabled(="")?/g, '');
    el.querySelector('input[type=radio][value=household]').click();   // the full redraw, to compare with
    expect(el.querySelectorAll('.cc-wizard-handle-input').length).toBe(1);
    expect(el.querySelectorAll('[data-testid=create-founder-persona]').length).toBe(1);
    expect(landed).toBe(el.innerHTML.replace(/ disabled(="")?/g, ''));
    type(handleField(el), 'anna');
    expect(next(el).disabled).toBe(false);
  });
});
