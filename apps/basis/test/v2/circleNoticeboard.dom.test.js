// @vitest-environment happy-dom
import { describe, it, expect, vi } from 'vitest';
import { renderCircleNoticeboard } from '../../web/v2/circleNoticeboard.js';

const t = (k) => k;   // identity → keys are the assertable text
function mount() { const el = document.createElement('div'); document.body.appendChild(el); return el; }

describe('renderCircleNoticeboard — embeds[] surfacing', () => {
  it('renders a "See also" chip per embed (icon + type label + label/ref)', () => {
    const el = mount();
    renderCircleNoticeboard(el, { t, posts: [{
      id: 'p1', type: 'ask', text: 'Need help installing solar panels',
      embeds: [
        { type: 'task', ref: 'urn:dec:item:T-solar', label: 'Solar install' },
        { type: 'calendar-event', ref: 'evt-1' },
      ],
    }] });
    const chips = el.querySelectorAll('.cc-noticeboard__embed');
    expect(chips).toHaveLength(2);
    expect(el.querySelector('.cc-noticeboard__embeds-label').textContent).toBe('circle.embed.see_also');
    // identity t() returns the key → the renderer falls back to the RAW type
    // (in the app t() returns the localized "Task"). icon + type + the label.
    expect(chips[0].textContent).toBe('✅ task: Solar install');
    expect(chips[0].dataset.ref).toBe('urn:dec:item:T-solar');
    // event chip: no label → shortened ref
    expect(chips[1].textContent).toBe('📅 calendar-event: evt-1');
  });

  it('reads pinboard-legacy source.embeds too', () => {
    const el = mount();
    renderCircleNoticeboard(el, { t, posts: [{
      id: 'p2', type: 'offer', text: 'x', source: { embeds: [{ type: 'request', ref: 'P-1' }] },
    }] });
    expect(el.querySelectorAll('.cc-noticeboard__embed')).toHaveLength(1);
  });

  it('renders no embeds block when a post has none', () => {
    const el = mount();
    renderCircleNoticeboard(el, { t, posts: [{ id: 'p3', type: 'ask', text: 'plain' }] });
    expect(el.querySelector('.cc-noticeboard__embeds')).toBeNull();
  });

  it('a task chip is tappable + a tap fires onEmbedOpen with the screen', () => {
    const el = mount();
    const onEmbedOpen = vi.fn();
    renderCircleNoticeboard(el, { t, onEmbedOpen, posts: [{
      id: 'p4', type: 'ask', text: 'help', embeds: [{ type: 'task', ref: 't9', label: 'Wire it' }],
    }] });
    const chip = el.querySelector('.cc-noticeboard__embed--tappable');
    expect(chip.tagName).toBe('BUTTON');
    chip.click();
    expect(onEmbedOpen).toHaveBeenCalledWith({ type: 'task', ref: 't9', screen: 'tasks' });
  });
});

describe('renderCircleNoticeboard — who offers what I asked', () => {
  const matches = [{ webid: 'w-bram', address: 'addr-bram', label: '@bram', offering: 'bike repair' }];

  it('paints the matches under MY ask, each with Ask and Skip routed through onAction', () => {
    const el = mount();
    const onAction = vi.fn();
    renderCircleNoticeboard(el, { t, onAction, posts: [{ id: 'p1', type: 'ask', text: 'bike repair?', mine: true, matches }] });
    expect(el.querySelector('.cc-noticeboard__matches .circle-offering-matches__title').textContent).toBe('circle.offerings.matches_for_ask');
    expect(el.querySelector('.circle-offering-matches__offering').textContent).toBe('bike repair');
    el.querySelector('.circle-offering-matches__ask').click();
    el.querySelector('.circle-offering-matches__skip').click();
    expect(onAction.mock.calls.map((c) => [c[0].action, c[0].match])).toEqual([['askMatch', 'w-bram'], ['skipMatch', 'w-bram']]);
  });

  it("paints nothing under someone else's post, or under mine without matches", () => {
    const el = mount();
    renderCircleNoticeboard(el, { t, posts: [
      { id: 'p1', type: 'ask', text: 'x', mine: false, matches },
      { id: 'p2', type: 'ask', text: 'y', mine: true, matches: [] },
    ] });
    expect(el.querySelector('.cc-noticeboard__matches')).toBeNull();
  });
});

// THE LINE UNDER A POST (2026-12-22): a post written here that has not left this device says so, in the bubble's words;
// the line moves alone (the composer is never rebuilt for it).
describe('a noticeboard post\'s delivery line', () => {
  it('paints it on the post that waits, and repaints that line alone when it moves', async () => {
    const { repaintItemLines } = await import('../../web/v2/itemDeliveryLine.js');
    const el = mount();
    const waits = { state: 'pending', glyph: '○', labelKey: 'circle.chat.delivery.waiting_for_connection' };
    renderCircleNoticeboard(el, { t, deliveryOf: (p) => (p.id === 'p1' ? waits : null), posts: [
      { id: 'p1', type: 'ask', text: 'Wie heeft een ladder?' }, { id: 'p2', type: 'offer', text: 'Soep over' },
    ] });
    expect(el.querySelector('[data-post-id="p1"] .item-delivery-line').textContent).toContain('waiting_for_connection');
    expect(el.querySelector('[data-post-id="p2"] .item-delivery-line')).toBe(null);
    const composer = el.querySelector('textarea, input');
    expect(repaintItemLines(el, 'p1', null, t)).toBe(1);
    expect(el.querySelector('[data-post-id="p1"] .item-delivery-line')).toBe(null);
    expect(el.querySelector('textarea, input')).toBe(composer);
  });
});

// A post keeps its words until it lands: a refused post (the circle's key not here yet) leaves them in the field.
describe('renderCircleNoticeboard — the words stay until the post lands', () => {
  it('submitting does not empty the field: the host clears it only when the post landed', () => {
    const c = document.createElement('div');
    const posted = [];
    renderCircleNoticeboard(c, { posts: [], t: (k) => k, onPost: (p) => posted.push(p) });
    const input = c.querySelector('.cc-noticeboard__input');
    input.value = 'Heeft iemand een boormachine?';
    c.querySelector('form').dispatchEvent(new Event('submit', { cancelable: true }));
    expect(posted.map((p) => p.text)).toEqual(['Heeft iemand een boormachine?']);
    expect(input.value).toBe('Heeft iemand een boormachine?');
  });
  it('a repaint shows the words the host kept, and typing tells the host', () => {
    const c = document.createElement('div');
    const said = [];
    renderCircleNoticeboard(c, { posts: [], t: (k) => k, draft: 'kept words', onDraft: (v) => said.push(v) });
    const input = c.querySelector('.cc-noticeboard__input');
    expect(input.value).toBe('kept words');
    input.value = 'kept words!';
    input.dispatchEvent(new Event('input'));
    expect(said).toEqual(['kept words!']);
  });
});
