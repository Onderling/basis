// @vitest-environment happy-dom
/**
 * THE ONE ASK BUTTON: under my ask per match, and on a member's card per offering they show. It opens a field, sends the
 * question, and says what became of it. Whether questions land in their list is their switch and is not shown here.
 */
import { describe, it, expect, vi } from 'vitest';
import { normalizeCircleMembers } from '@onderling/kring-host/circleMembers';
import { askStateIn, sendOfferingAsk } from '../../src/v2/offeringAskForm.js';
import { askMatchChoices } from '../../src/v2/askMatches.js';
import { renderOfferingMatches } from '../../web/v2/circleOfferingMatches.js';
import { renderMemberPersonaCard } from '../../web/v2/circleMemberCard.js';

const t = (k, p) => (p ? `${k}${JSON.stringify(p)}` : k);
const el = () => document.body.appendChild(document.createElement('div'));
const tick = () => new Promise((r) => setTimeout(r, 0));
const row = (props) => ({ webid: 'w-bram', handle: 'bram', circleAddress: 'addr-bram', personaProperties: { boor: { kind: 'offering', text: 'boormachine uitlenen', tags: [] }, ...props } });

describe('what became of the question', () => {
  const q = { circleId: 'k1', who: 'w-bram', offering: 'boormachine uitlenen', text: 'Mag ik hem lenen?' };
  it('sent, not possible to send privately, and anything else in one plain line', async () => {
    const ask = vi.fn(async () => ({ ok: true }));
    expect(await sendOfferingAsk({ ask, ...q })).toEqual({ sent: true, key: 'circle.offerings.ask.sent' });
    expect(ask).toHaveBeenCalledWith(q);
    expect(await sendOfferingAsk({ ask: async () => ({ ok: false, reason: 'unsealed' }), ...q })).toEqual({ sent: false, key: 'circle.offerings.ask.not_private' });
    expect(await sendOfferingAsk({ ask: async () => ({ ok: false, reason: 'whatever' }), ...q })).toEqual({ sent: false, key: 'circle.offerings.ask.failed' });
    expect(await sendOfferingAsk({ ask: async () => { throw new Error('x'); }, ...q })).toEqual({ sent: false, key: 'circle.offerings.ask.failed' });
  });
});

describe('away, from what the member released here', () => {
  const away = (props) => normalizeCircleMembers({ members: [row(props)] })[0].away;
  it('marked only when they say away', () => {
    expect(away({ availability: 'away' })).toBe(true);
    expect(away({ availability: { state: 'away' } })).toBe(true);
    expect(away({ availability: 'open' })).toBeUndefined();
    expect(away({})).toBeUndefined();
  });
  it('a match carries it', () => {
    const members = normalizeCircleMembers({ members: [row({ availability: 'away' })] });
    const [m] = askMatchChoices({ id: 'p1', type: 'ask', text: 'boormachine', addedBy: 'me' }, { viewerId: 'me', members });
    expect(m.away).toBe(true);
  });
});

describe('under my ask', () => {
  const paint = (box, states, onSendAsk, extra = {}) => renderOfferingMatches(box, {
    t, matches: [{ id: 'w-bram', label: 'Bram', offering: 'boormachine uitlenen', source: 'human', ...extra }],
    onAsk: vi.fn(), onSkip: vi.fn(), onSendAsk, askStateOf: (r) => askStateIn(states, r.id, { text: 'Wie heeft een boormachine?' }),
  });
  it('Ask opens the field with my own words, sends them, and says so; a repaint keeps what I typed', async () => {
    const states = new Map(); const send = vi.fn(async () => ({ sent: true, key: 'circle.offerings.ask.sent' }));
    let box = el(); paint(box, states, send);
    expect(box.querySelector('textarea')).toBeNull();
    box.querySelector('.circle-offering-matches__ask').click();
    const field = box.querySelector('textarea');
    expect(field.value).toBe('Wie heeft een boormachine?');
    field.value = 'Mag ik hem zaterdag?'; field.dispatchEvent(new Event('input'));
    box = el(); paint(box, states, send);
    expect(box.querySelector('textarea').value).toBe('Mag ik hem zaterdag?');
    box.querySelector('.cc-ask__send').click(); await tick();
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ id: 'w-bram' }), 'Mag ik hem zaterdag?');
    expect(box.querySelector('.cc-ask__said').textContent).toBe('circle.offerings.ask.sent');
    expect(box.querySelector('textarea')).toBeNull();
    expect(box.querySelector('.cc-ask__open')).not.toBeNull();
  });
  it('refused: the words stay in the field; empty words are not sent', async () => {
    const states = new Map(); const send = vi.fn(async () => ({ sent: false, key: 'circle.offerings.ask.failed' }));
    const box = el(); paint(box, states, send);
    box.querySelector('.circle-offering-matches__ask').click();
    box.querySelector('.cc-ask__send').click(); await tick();
    expect(box.querySelector('textarea').value).toBe('Wie heeft een boormachine?');
    const f = box.querySelector('textarea'); f.value = '  '; f.dispatchEvent(new Event('input'));
    box.querySelector('.cc-ask__send').click(); await tick();
    expect(send).toHaveBeenCalledTimes(1);
  });
  it('the button says it when they are away', () => {
    const box = el(); paint(box, new Map(), vi.fn(), { away: true });
    expect(box.querySelector('.circle-offering-matches__ask').textContent).toBe('circle.offerings.ask.button_away');
  });
});

describe("on a member's card", () => {
  const [member] = normalizeCircleMembers({ members: [row()] });
  it('one Ask per offering they show; none without a way to send', async () => {
    const send = vi.fn(async () => ({ sent: true, key: 'circle.offerings.ask.sent' }));
    const box = el(); const states = new Map();
    renderMemberPersonaCard(box, { member, t, onSendAsk: send, askStateOf: (o) => askStateIn(states, o.text) });
    const line = box.querySelector('[data-section="membercard-offerings"] [data-offering="boor"]');
    expect(line.textContent).toContain('boormachine uitlenen');
    line.querySelector('.cc-ask__ask').click();
    const f = line.querySelector('textarea'); f.value = 'Mag het?'; f.dispatchEvent(new Event('input'));
    line.querySelector('.cc-ask__send').click(); await tick();
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ text: 'boormachine uitlenen' }), 'Mag het?');
    const [coarse] = normalizeCircleMembers({ members: [{ ...row(), personaProperties: { boor: { categoryId: 'tools' } } }] });
    const cat = el(); renderMemberPersonaCard(cat, { member: coarse, t, onSendAsk: send, askStateOf: (o) => askStateIn(states, o.text) });
    expect(cat.querySelector('.cc-ask__ask'), 'a category only: nothing to ask about').toBeNull();
    const bare = el(); renderMemberPersonaCard(bare, { member, t });
    expect(bare.querySelector('[data-section="membercard-offerings"]')).toBeNull();
  });
});
