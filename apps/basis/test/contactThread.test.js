/**
 * contactThread — the contact DM thread DOM render (feedback-extension).
 * @vitest-environment happy-dom
 */
import { describe, it, expect, vi } from 'vitest';
import { renderContactThread } from '../web/v2/contactThread.js';

const t = (k, v) => (v ? `${k}:${JSON.stringify(v)}` : k);

describe('renderContactThread', () => {
  it('renders user + bot bubbles in order', () => {
    const el = renderContactThread(document.createElement('div'), {
      name: 'Feedback bot', t,
      messages: [
        { origin: 'user', text: 'de wachtlijst is te lang' },
        { origin: 'bot', text: 'bedankt, ik stuur dit door' },
      ],
    });
    const msgs = el.querySelectorAll('.cc-cthread__msg');
    expect(msgs).toHaveLength(2);
    expect(msgs[0].classList.contains('cc-cthread__msg--user')).toBe(true);
    expect(msgs[0].querySelector('.cc-cthread__bubble').textContent).toBe('de wachtlijst is te lang');
    expect(msgs[1].classList.contains('cc-cthread__msg--bot')).toBe(true);
  });

  it('a question about an offering says so above its words; its remark can be put away, one about lost text cannot', () => {
    const onDismissNote = vi.fn();
    const asked = { origin: 'bot', text: 'Kan het?', messageId: 'm1', offeringAsk: { circleId: 'k', offering: 'fietsen maken', id: 'q' } };
    const failed = { origin: 'bot', text: 'En dit?', messageId: 'm2', held: 'ask-off' };
    const el = renderContactThread(document.createElement('div'), { name: 'Bea', t, onDismissNote, messages: [asked, failed, { origin: 'bot', text: 'x', messageId: 'm3', held: 'cut' }] });
    expect([...el.querySelectorAll('.cc-cthread__offering-ref')].map((n) => n.textContent)).toEqual(['circle.contacts.questions.turn.asks:{"offering":"fietsen maken"}']);
    expect([...el.querySelectorAll('.cc-cthread__held')].map((n) => n.firstChild.textContent)).toEqual(['circle.contacts.held.ask_off', 'circle.contacts.held.cut']);
    const away = el.querySelectorAll('.cc-cthread__held-dismiss');
    expect(away).toHaveLength(1);
    away[0].click();
    expect(onDismissNote).toHaveBeenCalledWith(failed);
  });

  it('submitting the composer fires onSend with the trimmed text + clears the input', () => {
    const onSend = vi.fn();
    const el = renderContactThread(document.createElement('div'), { name: 'Bot', t, onSend });
    const input = el.querySelector('.cc-cthread__input');
    input.value = '  hello  ';
    el.querySelector('.cc-cthread__composer').dispatchEvent(new Event('submit'));
    expect(onSend).toHaveBeenCalledWith('hello');
    expect(input.value).toBe('');
  });

  it('does not fire onSend for an empty/whitespace message', () => {
    const onSend = vi.fn();
    const el = renderContactThread(document.createElement('div'), { name: 'Bot', t, onSend });
    el.querySelector('.cc-cthread__input').value = '   ';
    el.querySelector('.cc-cthread__composer').dispatchEvent(new Event('submit'));
    expect(onSend).not.toHaveBeenCalled();
  });

  it('renders reply buttons + routes a tap to onButtonTap', () => {
    const onButtonTap = vi.fn();
    const msg = { origin: 'bot', text: 'Doorsturen?', buttons: [{ id: 'yes', label: 'Ja' }] };
    const el = renderContactThread(document.createElement('div'), { name: 'Bot', t, messages: [msg], onButtonTap });
    const btn = el.querySelector('.cc-cthread__btn');
    expect(btn.textContent).toBe('Ja');
    btn.click();
    // …with the click itself (a share of how to reach me takes the press it came from)
    expect(onButtonTap).toHaveBeenCalledWith({ id: 'yes', label: 'Ja' }, msg, expect.objectContaining({ type: 'click' }));
  });

  it('renders the language picker (langValue + onLangChange) + routes a tap', () => {
    const onLangChange = vi.fn();
    const el = renderContactThread(document.createElement('div'), { name: 'Bot', t, langValue: 'nl', onLangChange });
    const btns = [...el.querySelectorAll('.cc-cthread__lang-btn')];
    expect(btns.map((b) => b.textContent)).toEqual(['NL', 'EN']);
    expect(el.querySelector('.cc-cthread__lang-btn.is-active').textContent).toBe('NL');
    btns.find((b) => b.dataset.lang === 'en').click();
    expect(onLangChange).toHaveBeenCalledWith('en');
  });

  it('omits the language picker when langValue is not set', () => {
    const el = renderContactThread(document.createElement('div'), { name: 'Bot', t });
    expect(el.querySelector('.cc-cthread__lang')).toBe(null);
  });

  it('renders the per-circle privacy badge (icon + label) + routes a tap to onPrivacyTap', () => {
    const onPrivacyTap = vi.fn();
    const el = renderContactThread(document.createElement('div'), {
      name: 'Bot', t, privacy: { level: 'sharing', icon: '🛡', label: 'Privacy: sharing' }, onPrivacyTap,
    });
    const badge = el.querySelector('.cc-cthread__privacy');
    expect(badge).not.toBe(null);
    expect(badge.dataset.level).toBe('sharing');
    expect(badge.textContent).toContain('Privacy: sharing');
    badge.click();
    expect(onPrivacyTap).toHaveBeenCalled();
  });

  it('uses the ⚠️ icon + risk modifier + pulse class for the earned risk state', () => {
    const el = renderContactThread(document.createElement('div'), {
      name: 'Bot', t, privacy: { level: 'risk', icon: '⚠️', label: 'Privacy: ⚠ risk', pulse: true },
    });
    const badge = el.querySelector('.cc-cthread__privacy--risk');
    expect(badge).not.toBe(null);
    expect(badge.textContent).toContain('⚠️');
    expect(badge.classList.contains('is-pulse')).toBe(true);
  });

  it('the seal from the shared mark: nothing in the strong case, one plain line with its words behind a tap in the weaker', () => {
    const person = renderContactThread(document.createElement('div'), { name: 'Bea', t,
      sealed: { level: 'person', nameLabel: 'circle.contacts.sealed_person', header: null } });
    expect(person.querySelector('.cc-cthread__sealed'), 'a seal line in the strong case').toBeNull();
    expect(person.querySelector('.cc-cthread__header')?.dataset.sealLevel, 'the level stays readable on the header').toBe('person');
    expect(person.textContent).not.toMatch(/🔐|🔒/);
    person.querySelector('.cc-cthread__title').click();   // the strong case stays findable in words: a tap on the name
    expect(person.querySelector('.cc-cthread__sealed-note')?.hidden).toBe(false);
    expect(person.querySelector('.cc-cthread__sealed-note')?.textContent).toBe('circle.contacts.sealed_person');
    const device = renderContactThread(document.createElement('div'), { name: 'Bea', t,
      sealed: { level: 'device', nameLabel: 'circle.contacts.sealed_device', header: { label: 'circle.contacts.sealed_device', explain: 'the explanation' } } });
    const line = device.querySelector('.cc-cthread__header .cc-cthread__sealed');
    expect(line?.dataset.level).toBe('device');
    expect(line?.textContent).toContain('circle.contacts.sealed_device');
    expect(device.querySelector('.cc-cthread__sealed-note')?.hidden).toBe(true);
    line.click();
    expect(device.querySelector('.cc-cthread__sealed-note')?.textContent).toBe('the explanation');
    line.click();
    expect(device.querySelector('.cc-cthread__sealed-note')?.hidden, 'a second tap closes it').toBe(true);
    // a host that has not read it yet (the status is async) paints no line; it then paints the weaker case on a failed read
    expect(renderContactThread(document.createElement('div'), { name: 'Bea', t }).querySelector('.cc-cthread__sealed')).toBeNull();
  });

  it('says the pre-send floor under the header when the contact declared one, and nothing otherwise', () => {
    const el = renderContactThread(document.createElement('div'), { name: 'Bot', t, floor: { label: 'circle.contacts.presend_floor' } });
    expect(el.querySelector('.cc-cthread__floor').textContent).toContain('circle.contacts.presend_floor');
    const none = renderContactThread(document.createElement('div'), { name: 'Bot', t, floor: null });
    expect(none.querySelector('.cc-cthread__floor')).toBeNull();
  });

  it('omits the privacy badge when privacy is not applicable (null)', () => {
    const el = renderContactThread(document.createElement('div'), { name: 'Bot', t, privacy: null });
    expect(el.querySelector('.cc-cthread__privacy')).toBe(null);
  });

  it('shows the busy + error states', () => {
    const el = renderContactThread(document.createElement('div'), { name: 'Bot', t, busy: true, error: true });
    expect(el.querySelector('.cc-cthread__sending').textContent).toBe('circle.contacts.sending');
    expect(el.querySelector('.cc-cthread__error').textContent).toContain('circle.contacts.send_failed');
  });

  it('back link fires onBack', () => {
    const onBack = vi.fn();
    const el = renderContactThread(document.createElement('div'), { name: 'Bot', t, onBack });
    el.querySelector('.cc-cthread__back').click();
    expect(onBack).toHaveBeenCalled();
  });

  it('renders the bot’s skills as /chips + a tap fires onSkillTap (P4 in-thread)', () => {
    const onSkillTap = vi.fn();
    const el = renderContactThread(document.createElement('div'), {
      name: 'Bot', t, onSkillTap,
      skills: [{ id: 'summarise', description: 'Summarise' }, { id: 'sentiment' }],
    });
    const chips = el.querySelectorAll('.cc-cthread__skill');
    expect([...chips].map((c) => c.textContent)).toEqual(['/summarise', '/sentiment']);
    expect(chips[0].title).toBe('Summarise');
    chips[0].click();
    expect(onSkillTap).toHaveBeenCalledWith({ id: 'summarise', description: 'Summarise' });
  });

  it('omits the skills row when the contact exposes none', () => {
    const el = renderContactThread(document.createElement('div'), { name: 'Bot', t, skills: [] });
    expect(el.querySelector('.cc-cthread__skills')).toBeNull();
  });
});

describe('Verbergen / Tonen in the thread header (L106)', () => {
  it('a shown contact gets Verbergen and the scope note; the tap asks to hide', () => {
    const onToggleHidden = vi.fn();
    const el = renderContactThread(document.createElement('div'), { name: 'Wilfred', t, hidden: false, onToggleHidden });
    const btn = el.querySelector('.cc-cthread__hide');
    expect(btn.textContent).toBe('circle.contacts.hide');
    // what hiding is and is not: no standing line; said when Hide is tapped, as what the tap will do
    expect(el.querySelector('.cc-cthread__hide-note')).toBeNull();
    const asked = vi.fn(() => true);
    globalThis.confirm = asked;
    btn.click();
    expect(asked).toHaveBeenCalledWith('circle.contacts.hide_note');
    delete globalThis.confirm;
    expect(onToggleHidden).toHaveBeenCalledWith(true);
  });
  it('a hidden contact gets Tonen; the tap asks to show', () => {
    const onToggleHidden = vi.fn();
    const el = renderContactThread(document.createElement('div'), { name: 'Wilfred', t, hidden: true, onToggleHidden });
    const btn = el.querySelector('.cc-cthread__hide');
    expect(btn.textContent).toBe('circle.contacts.unhide');
    btn.click();
    expect(onToggleHidden).toHaveBeenCalledWith(false);
  });
  it('a bot thread, or a caller without the seam, has no control', () => {
    expect(renderContactThread(document.createElement('div'), { name: 'Bot', t }).querySelector('.cc-cthread__hide')).toBe(null);
  });
  it('the turn that brought a hidden contact back carries the marker: a system line ABOVE its bubble, from the locale', () => {
    const el = renderContactThread(document.createElement('div'), { name: 'W', t, messages: [{ origin: 'bot', text: 'eerder' }, { origin: 'bot', text: 'ben ik er nog?', returned: true }] });
    const sys = el.querySelectorAll('.cc-cthread__system');
    expect(sys.length, 'one marker, for the one returning turn').toBe(1);
    expect(sys[0].textContent).toBe('circle.contacts.returned_marker');
    expect(sys[0].nextElementSibling?.textContent, 'the marker sits right above the turn that brought them back').toContain('ben ik er nog?');
    expect(sys[0].closest('.cc-cthread__bubble'), 'a system line, not a bubble from either side').toBe(null);
  });
  it('a turn held after a refusal says what it could not keep: one plain line above its bubble; an unknown note says nothing', () => {
    const el = renderContactThread(document.createElement('div'), { name: 'W', t, messages: [
      { origin: 'bot', text: 'heel lang', held: 'cut' }, { origin: 'bot', text: 'gewoon' }, { origin: 'bot', text: 'raar', held: 'nonsense' },
    ] });
    const held = el.querySelectorAll('.cc-cthread__held');
    expect(held.length).toBe(1);
    expect(held[0].textContent).toBe('circle.contacts.held.cut');
    expect(held[0].nextElementSibling?.textContent, 'on that turn').toContain('heel lang');
  });
});
