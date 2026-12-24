// @vitest-environment happy-dom
/**
 * A person is naming themselves on the join wizard's last step while its background reads come back. The field in use
 * is never replaced: what the reads bring is painted around it.
 */
import { describe, it, expect, vi } from 'vitest';
import { renderJoinGroupWizard } from '../../src/web/wizards/joinGroupWizard.js';

const invite = { kind: 'membershipCode', groupId: 'b1', code: 'c1', suggestedReveal: 'handle' };

function boot() {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const land = {};
  const wait = (key, reply) => { const p = new Promise((r) => { land[key] = () => r(reply); }); return p; };
  const personas = wait('personas', { items: [{ agentId: 'default', name: '', role: 'profile' }, { agentId: 'street', name: 'Street', role: 'profile' }] });
  const profile = wait('profile', { entry: { handle: '', displayName: '' } });
  const callSkill = vi.fn((app, op) => {
    if (op === 'listAgents') return personas;
    if (op === 'getMyProfile') return profile;
    return Promise.resolve({});
  });
  renderJoinGroupWizard({ container: el, doc: document, args: { invite }, callSkill, onClose: vi.fn(), onDispatched: vi.fn(), circles: [{ id: 'g2', name: 'Buurt' }] });
  return { el, land };
}
const primary = (el) => el.querySelector('.cc-wizard-btn-primary');
const type = (input, v) => { input.value = v; input.dispatchEvent(new Event('input')); };
const tick = () => new Promise((r) => { setTimeout(r, 0); });
async function toLastStep(el) {
  await tick();
  for (let i = 0; i < 2; i += 1) {
    const must = el.querySelector('.cc-wizard-body input[type=checkbox]:not([data-cap])');
    if (must) { must.checked = true; must.dispatchEvent(new Event('change')); }
    primary(el).click();
  }
  await vi.waitFor(() => expect(el.querySelector('.cc-wizard-fold')).toBeTruthy());
}
const nameField = (el) => el.querySelector('.cc-wizard-fold .cc-wizard-handle-input');

describe('join wizard: typing while the background reads come back', () => {
  it('the same field, still focused; the rest of the name arrives; what was read stands around it', async () => {
    const { el, land } = boot();
    await toLastStep(el);
    const field = nameField(el);
    field.focus();
    type(field, 'Sa');
    land.personas();
    land.profile();
    await vi.waitFor(() => {
      expect(el.querySelector('.cc-wizard-persona-select')).toBeTruthy();
      expect(el.querySelector('.cc-wizard-link-select')).toBeTruthy();
      expect(el.querySelector('.cc-wizard-reveal-suggested')).toBeTruthy();
    });
    expect(nameField(el) === field, 'the field in use was replaced').toBe(true);
    expect(document.activeElement === field, 'the caret left the field').toBe(true);
    type(field, 'Sam');
    expect(el.querySelector('.cc-wizard-submit').disabled).toBe(false);
    const landed = el.innerHTML;
    // a full redraw from the same state, to compare with: pick the persona that is already picked
    el.querySelector('.cc-wizard-persona-select').dispatchEvent(new Event('change'));
    expect(nameField(el) === field).toBe(false);
    expect(landed).toBe(el.innerHTML);
  });

  it('the name of a new persona, typed meanwhile, keeps its field too', async () => {
    const { el, land } = boot();
    await toLastStep(el);
    el.querySelector('.cc-wizard-new-persona-open').click();
    const field = el.querySelector('.cc-wizard-new-persona-name');
    field.focus();
    type(field, 'Buur');
    land.personas();
    land.profile();
    await vi.waitFor(() => expect(el.querySelector('.cc-wizard-link-select')).toBeTruthy());
    expect(el.querySelector('.cc-wizard-new-persona-name') === field, 'the field in use was replaced').toBe(true);
    expect(document.activeElement === field).toBe(true);
  });
});
