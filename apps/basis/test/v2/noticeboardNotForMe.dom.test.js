// @vitest-environment happy-dom
/**
 * "Not for me" under a matched post on the web board: one small button opens the answers (this post only, or stop
 * matching on a label the match rests on), an answer is handed to the host; and the quiet offer, when the host has one,
 * stands above the list with its two answers. What is stored and filtered is `matchDeclines.test.js`.
 */
import { describe, it, expect } from 'vitest';
import { renderCircleNoticeboard } from '../../web/v2/circleNoticeboard.js';

const t = (k, v) => (v?.label ? `${k}:${v.label}` : k);
const matched = { id: 'p1', text: 'Band lek', addedBy: 'ann', resonance: { reason: 'you both name: fiets', matches: [{ key: 'fiets-key', kind: 'offering', sharedTags: ['fiets'], reason: { kind: 'tags', tags: ['fiets'] } }] } };
function mount(props) { const el = document.createElement('div'); document.body.appendChild(el); renderCircleNoticeboard(el, { t, posts: [matched, { id: 'p2', text: 'Iets anders', addedBy: 'bob' }], ...props }); return el; }

describe('"not for me" under a match', () => {
  it('only a matched post has the button; the answers open on a tap', () => {
    const el = mount({ onAction: () => {} });
    expect(el.querySelectorAll('.cc-noticeboard__notforme-open')).toHaveLength(1);
    expect(el.querySelector('.cc-noticeboard__notforme-choice')).toBeNull();
    el.querySelector('.cc-noticeboard__notforme-open').click();
    expect([...el.querySelectorAll('.cc-noticeboard__notforme-choice')].map((b) => b.textContent))
      .toEqual(['circle.match.not_this_post', 'circle.match.stop_label:fiets']);
  });

  it('an answer goes to the host: the post alone, or the label', () => {
    const calls = [];
    const el = mount({ onAction: (a) => calls.push([a.action, a.post.id, a.word]) });
    el.querySelector('.cc-noticeboard__notforme-open').click();
    const [post, label] = el.querySelectorAll('.cc-noticeboard__notforme-choice');
    post.click(); label.click();
    expect(calls).toEqual([['notForMe', 'p1', null], ['notForMe', 'p1', 'fiets']]);
  });

  it('the quiet offer stands above the list and hands its answer to the host', () => {
    const calls = [];
    const el = mount({ onAction: (a) => calls.push([a.action, a.accept]), quietOffer: { driverKey: 'fiets-key', label: 'bicycle', word: 'fiets' } });
    const offer = el.querySelector('.cc-noticeboard__quiet-offer');
    expect(offer.textContent).toContain('circle.match.quiet_offer:fiets');
    offer.querySelector('[data-accept="true"]').click();
    offer.querySelector('[data-accept="false"]').click();
    expect(calls).toEqual([['quietOffer', true], ['quietOffer', false]]);
    expect(mount({ onAction: () => {} }).querySelector('.cc-noticeboard__quiet-offer')).toBeNull();
  });
});
