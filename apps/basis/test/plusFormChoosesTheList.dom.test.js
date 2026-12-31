// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * THE "+" LIST ITEM FORM CHOOSES THE LIST. The op declares its `list` param as a picker over the circle's lists
 * (`pickerSource: {listOp: 'listLists'}`), and both forms know how to draw a picker, but neither "+" form was handed
 * the fetcher, so a person had to type the list's name. Now both shells hand their "+" form the circle's lists through
 * the shared fetcher (`makePickerFetcher`), and a pick on a form that asks more than the pick SELECTS it (the person
 * still types the entry) instead of sending the form at once: `pickSubmits` decides that once, for both forms.
 *
 * @vitest-environment happy-dom
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildFormSpec } from '../src/forms/buildFormSpec.js';
import { renderForm } from '../src/web/domForm.js';
import * as pickers from '../src/forms/pickerChoices.js';

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const pickSubmits = (...a) => pickers.pickSubmits(...a);

const listItemSpec = () => buildFormSpec({
  opParams: [
    { name: 'list', kind: 'string', required: true, pickerSource: { listOp: 'listLists', appOrigin: 'lists' } },
    { name: 'text', kind: 'string', required: true },
  ],
  missing: [], prefilledArgs: {}, opId: 'addToList', appOrigin: 'lists',
});
const pickOnlySpec = () => buildFormSpec({
  opParams: [{ name: 'list', kind: 'string', required: true, pickerSource: { listOp: 'listLists' } }],
  missing: [], prefilledArgs: {}, opId: 'openList', appOrigin: 'lists',
});

describe('a pick sends the form when it is the last open question', () => {
  it('pickSubmits: a lone picker yes; beside an empty required field no; beside a filled one yes', () => {
    expect(pickSubmits(pickOnlySpec(), {}, 'list')).toBe(true);
    expect(pickSubmits(listItemSpec(), { text: '' }, 'list')).toBe(false);
    expect(pickSubmits(listItemSpec(), { text: '  ' }, 'list')).toBe(false);
    expect(pickSubmits(listItemSpec(), { text: 'stofzuigen' }, 'list')).toBe(true);
  });

  it('the web form: words first, then the pick, sends both at once (the screen\'s own flow)', async () => {
    const onSubmit = vi.fn();
    const pickerFetcher = async () => [{ id: 'l1', label: 'Boodschappen' }];
    const el = renderForm(listItemSpec(), { doc: document, onSubmit, pickerFetcher });
    document.body.appendChild(el);
    await new Promise((r) => setTimeout(r, 0));
    el.querySelector('input[name="text"]').value = 'kaas';
    el.querySelector('form').requestSubmit = undefined;   // happy-dom: the dispatch fallback
    el.querySelector('.cc-picker-row').click();
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ list: 'l1', text: 'kaas' });
    el.remove();
  });

  it('the web form: a pick before the words selects the list and sends nothing; the submit sends both', async () => {
    const onSubmit = vi.fn();
    const pickerFetcher = async () => [{ id: 'l1', label: 'Boodschappen' }, { id: 'l2', label: 'Klusjes' }];
    const el = renderForm(listItemSpec(), { doc: document, onSubmit, pickerFetcher });
    document.body.appendChild(el);
    await new Promise((r) => setTimeout(r, 0));
    const rows = el.querySelectorAll('.cc-picker-row');
    expect([...rows].map((b) => b.textContent)).toEqual(['Boodschappen', 'Klusjes']);
    rows[1].click();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(rows[1].getAttribute('aria-pressed')).toBe('true');
    expect(rows[0].getAttribute('aria-pressed')).toBe('false');
    el.querySelector('input[name="text"]').value = 'stofzuigen';
    el.querySelector('form').dispatchEvent(new Event('submit', { cancelable: true }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ list: 'l2', text: 'stofzuigen' });
    el.remove();
  });
});

describe('both shells hand their "+" form the circle\'s lists', () => {
  it('web: the "+" form gets the shared fetcher, and the side panel passes it to the form', () => {
    const web = read('../web/v2/circleApp.js');
    const open = web.slice(web.indexOf('function openAttachEntryForm'), web.indexOf('function openAttachEntryForm') + 1600);
    expect(open).toMatch(/pickerFetcher: makePickerFetcher\(/);
    expect(read('../src/web/pagePanel.js')).toMatch(/renderForm\(formSpec, \{[^}]*pickerFetcher/);
  });

  it('phone: the "+" form gets the choices from the same fetcher, and a pick beside a typed field selects', () => {
    const mobile = (read('../../basis-mobile/src/screens/v2/CircleLauncherScreen.js') + '\n' + read('../../basis-mobile/src/screens/v2/CircleDetailScreen.js'));
    const at = mobile.indexOf('<OpPageModal', mobile.indexOf('{attachForm ? ('));
    expect(mobile.slice(at, at + 900)).toMatch(/choices=\{attachChoices\}/);
    expect(mobile).toMatch(/attachChoices[\s\S]{0,1200}makePickerFetcher\(/);
    expect(read('../../basis-mobile/src/screens/v2/OpPageModal.js')).toMatch(/pickSubmits\(spec, /);
    expect(read('../src/web/domForm.js')).toMatch(/pickSubmits\(spec, /);
  });
});
