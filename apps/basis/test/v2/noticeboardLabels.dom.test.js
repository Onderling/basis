// @vitest-environment happy-dom
/**
 * The label chips on the board's composer (the ask card): the labels proposed for what is being typed, each OFF until
 * tapped, and the post carries the ones switched on with the category. `postLabelArgs` is what both shells hand to the
 * post op; the web composer is driven here.
 */
import { describe, it, expect } from 'vitest';
import { renderCircleNoticeboard } from '../../web/v2/circleNoticeboard.js';
import { postLabelArgs } from '../../src/v2/labelProposal.js';

const t = (k) => k;
function mount(props) { const el = document.createElement('div'); document.body.appendChild(el); renderCircleNoticeboard(el, { t, posts: [], ...props }); return el; }
const type = (el, value) => { const input = el.querySelector('.cc-noticeboard__input'); input.value = value; input.dispatchEvent(new Event('input')); };
const submit = (el) => el.querySelector('.cc-noticeboard__composer').dispatchEvent(new Event('submit'));

describe('postLabelArgs — what a post carries of its labels', () => {
  it('the labels switched on as required skills, and the category; none switched on is nothing', () => {
    expect(postLabelArgs({ text: 'Mijn fietsband is lek' })).toEqual({});
    expect(postLabelArgs({ text: 'Mijn fietsband is lek', on: ['bicycle', 'lek'] })).toEqual({ requiredSkills: ['bicycle', 'lek'], categoryId: 'vervoer' });
    expect(postLabelArgs({ text: 'Mijn fietsband is lek', on: ['bicycle'] })).toEqual({ requiredSkills: ['bicycle'], categoryId: 'vervoer' });
  });

  it('nothing at all for a text with no label: the post goes as it went before', () => {
    expect(postLabelArgs({ text: 'ik zoek hulp' })).toEqual({});
    expect(postLabelArgs({ text: '' })).toEqual({});
  });

  it('a label without a category carries no category', () => {
    expect(postLabelArgs({ text: 'Wie wil schaken?', on: ['chess'] })).toEqual({ requiredSkills: ['chess'] });
  });
});

describe('the board composer proposes labels as chips', () => {
  it('shows the chips for the draft and repaints them while typing', () => {
    const el = mount({ intent: 'ask', draft: 'Mijn fietsband is lek' });
    expect([...el.querySelectorAll('.cc-noticeboard__label')].map((b) => b.textContent)).toEqual(['bicycle', 'lek']);
    type(el, 'Heeft iemand een hamer?');
    expect([...el.querySelectorAll('.cc-noticeboard__label')].map((b) => b.textContent)).toEqual(['hammer']);
  });

  it('posts only the labels tapped on, with the category; untouched chips stay off and do not travel', () => {
    const posted = [];
    const el = mount({ intent: 'ask', draft: 'Mijn fietsband is lek', onPost: (p) => posted.push(p) });
    expect([...el.querySelectorAll('.cc-noticeboard__label')].map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'false']);
    el.querySelectorAll('.cc-noticeboard__label')[0].click();   // "bicycle" on
    submit(el);
    expect(posted).toEqual([{ intent: 'ask', text: 'Mijn fietsband is lek', requiredSkills: ['bicycle'], categoryId: 'vervoer' }]);
  });

  it('a post whose chips nobody tapped carries no label', () => {
    const posted = [];
    const el = mount({ intent: 'ask', draft: 'Mijn fietsband is lek', onPost: (p) => posted.push(p) });
    submit(el);
    expect(posted).toEqual([{ intent: 'ask', text: 'Mijn fietsband is lek' }]);
  });

  it('a tapped label survives a repaint: the host keeps it (`labelsOn` / `onLabels`), as it keeps the words', () => {
    let kept = [];
    const posted = [];
    const props = () => ({ intent: 'ask', draft: 'Mijn fietsband is lek', labelsOn: kept, onLabels: (v) => { kept = v; }, onPost: (p) => posted.push(p) });
    const el = mount(props());
    el.querySelectorAll('.cc-noticeboard__label')[0].click();   // "bicycle" on
    expect(kept).toEqual(['bicycle']);
    // the host repaints the board (a post landed elsewhere, a sync): the same container, drawn again
    el.replaceChildren();
    renderCircleNoticeboard(el, { t, posts: [], ...props() });
    expect([...el.querySelectorAll('.cc-noticeboard__label')].map((b) => b.getAttribute('aria-pressed'))).toEqual(['true', 'false']);
    submit(el);
    expect(posted).toEqual([{ intent: 'ask', text: 'Mijn fietsband is lek', requiredSkills: ['bicycle'], categoryId: 'vervoer' }]);
  });

  it('says what it costs when what is typed has no label, and posts it as before', () => {
    const posted = [];
    const el = mount({ intent: 'ask', draft: 'ik zoek hulp', onPost: (p) => posted.push(p) });
    expect(el.querySelector('.cc-noticeboard__labels-cost').textContent).toBe('circle.labels.none_cost');
    submit(el);
    expect(posted).toEqual([{ intent: 'ask', text: 'ik zoek hulp' }]);
  });
});
