import { describe, it, expect } from 'vitest';
import { createSpeakAsHeard } from '../../src/v2/speakAsHeard.js';

const C = 'circle-1';
const holdsAll = () => true;
// the scenarios below are re-keys: this device moved off each older address by a switch
const rekeyed = (s, ...addrs) => { for (const a of addrs) s.moved(C, a); return s; };

describe('a member is spoken to from the address it admits', () => {
  it('after a re-key, the member that still writes to the old address hears from the old address', () => {
    const s = rekeyed(createSpeakAsHeard(), 'old');
    s.heard(C, 'bob', 'old');
    expect(s.speakAs(C, 'bob', 'new', holdsAll)).toBe('old');
  });

  it('once the member writes to the new address, it hears from the new one, and a late envelope to the old does not undo that', () => {
    const s = rekeyed(createSpeakAsHeard(), 'old');
    s.heard(C, 'bob', 'old');
    expect(s.speakAs(C, 'bob', 'new', holdsAll)).toBe('old');
    s.heard(C, 'bob', 'new');
    expect(s.speakAs(C, 'bob', 'new', holdsAll)).toBe('new');
    s.heard(C, 'bob', 'old');
    expect(s.speakAs(C, 'bob', 'new', holdsAll)).toBe('new');
  });

  it('two re-keys in a row: the member that reached the middle address hears from the middle address', () => {
    const s = rekeyed(createSpeakAsHeard(), 'a0', 'a1');
    s.heard(C, 'bob', 'a0');
    expect(s.speakAs(C, 'bob', 'a1', holdsAll)).toBe('a0');
    s.heard(C, 'bob', 'a1');
    expect(s.speakAs(C, 'bob', 'a2', holdsAll)).toBe('a1');
  });

  it('an address whose key this device no longer holds is never spoken from: the current one is', () => {
    const s = rekeyed(createSpeakAsHeard(), 'old');
    s.heard(C, 'bob', 'old');
    expect(s.speakAs(C, 'bob', 'new', (a) => a !== 'old')).toBe('new');
  });

  it('a member never heard from, another circle, or a forgotten circle: the current address', () => {
    const s = rekeyed(createSpeakAsHeard(), 'old');
    s.heard(C, 'bob', 'old');
    expect(s.speakAs(C, 'carol', 'new', holdsAll)).toBe('new');
    expect(s.speakAs('circle-2', 'bob', 'new', holdsAll)).toBe('new');
    s.forget(C);
    expect(s.speakAs(C, 'bob', 'new', holdsAll)).toBe('new');
  });

  it('an address this device has retired is never spoken from: the next newer one it holds is (the retirement itself left first)', () => {
    const s = rekeyed(createSpeakAsHeard(), 'a0', 'a1');
    s.heard(C, 'bob', 'a0');
    expect(s.speakAs(C, 'bob', 'a1', holdsAll)).toBe('a0');
    s.retired(C, 'a0');
    expect(s.speakAs(C, 'bob', 'a1', holdsAll)).toBe('a1');
  });

  it('two re-keys while the member is silent: the middle address carries the second, until it is retired too', () => {
    const s = rekeyed(createSpeakAsHeard(), 'a0', 'a1');
    s.heard(C, 'bob', 'a0');
    expect(s.speakAs(C, 'bob', 'a1', holdsAll)).toBe('a0');
    s.retired(C, 'a0');
    expect(s.speakAs(C, 'bob', 'a2', holdsAll)).toBe('a1');
    s.retired(C, 'a1');
    expect(s.speakAs(C, 'bob', 'a2', holdsAll)).toBe('a2');
  });
  it('a member that writes to an address AFTER this device retired it has not folded the retirement: it still hears from it', () => {
    const s = rekeyed(createSpeakAsHeard(), 'a0', 'a1');
    s.heard(C, 'bob', 'a0');
    expect(s.speakAs(C, 'bob', 'a1', holdsAll)).toBe('a0');
    s.retired(C, 'a0');
    s.heard(C, 'bob', 'a0');
    expect(s.speakAs(C, 'bob', 'a1', holdsAll)).toBe('a0');
  });

  it('says when a member is spoken to from an address this device retired, so the caller can also speak as the current one', () => {
    const s = rekeyed(createSpeakAsHeard(), 'a0');
    s.heard(C, 'bob', 'a0');
    expect(s.spokenFromRetired(C, 'bob', 'a1', holdsAll), 'an older address, not retired').toBe(false);
    s.retired(C, 'a0');
    expect(s.spokenFromRetired(C, 'bob', 'a1', holdsAll), 'retired, and the member not heard since: spoken to as the current one').toBe(false);
    s.heard(C, 'bob', 'a0');   // a request of the member's that crossed the retirement looks like this too
    expect(s.speakAs(C, 'bob', 'a1', holdsAll)).toBe('a0');
    expect(s.spokenFromRetired(C, 'bob', 'a1', holdsAll)).toBe(true);
    s.heard(C, 'bob', 'a1');
    expect(s.spokenFromRetired(C, 'bob', 'a1', holdsAll), 'it wrote to the current one').toBe(false);
    expect(s.spokenFromRetired(C, 'never-heard', 'a1', holdsAll)).toBe(false);
  });
  it('after a restart, an address marked moved off AFTER the current one was seen still ranks older than it', () => {
    // at boot an envelope to the current address can land before the previous root's address is marked moved off
    const s = createSpeakAsHeard();
    s.heard(C, 'x', 'new');            // someone already writes to the current address
    s.moved(C, 'old');                 // then the restart re-installs the address moved off
    s.heard(C, 'b', 'old');            // the member away through the re-key writes to the old one
    expect(s.speakAs(C, 'b', 'new', holdsAll)).toBe('old');
    s.heard(C, 'b', 'new');            // handed over: it writes to the current one now
    expect(s.speakAs(C, 'b', 'new', holdsAll), 'the member was kept on the old address').toBe('new');
    expect(s.movedOff(C)).toEqual(['old']);
  });

  it('the current address is re-introduced to a member still on an older one, at most once per interval', () => {
    let t = 1000;
    const s = rekeyed(createSpeakAsHeard({ reintroduceEveryMs: 5000, now: () => t }), 'a0');
    s.heard(C, 'bob', 'a0');
    expect(s.reintroduceDue(C, 'bob', 'a1')).toBe(true);
    expect(s.reintroduceDue(C, 'bob', 'a1')).toBe(false);
    t += 5001;
    expect(s.reintroduceDue(C, 'bob', 'a1')).toBe(true);
    s.heard(C, 'bob', 'a1');
    t += 10000;
    expect(s.reintroduceDue(C, 'bob', 'a1'), 'the member writes to the current one: nothing to introduce').toBe(false);
    expect(s.reintroduceDue(C, 'carol', 'a1'), 'never heard from: nothing to introduce').toBe(false);
  });
  it('an older address this device never moved off by a re-key (two addresses live at once) is not spoken from, nor re-introduced over', () => {
    const s = createSpeakAsHeard();
    s.heard(C, 'bob', 'device-address');
    expect(s.speakAs(C, 'bob', 'persona-address', holdsAll)).toBe('persona-address');
    expect(s.reintroduceDue(C, 'bob', 'persona-address')).toBe(false);
  });
  it("a member's ask-back to the new address is no sign it admits it: it hears from the old one until its own envelope to the new is read", () => {
    const s = rekeyed(createSpeakAsHeard(), 'old');
    s.heard(C, 'bob', 'old');
    // the door counts the ask (and each repeat of it) before its payload is read…
    s.heard(C, 'bob', 'new');
    s.askedBack(C, 'bob', 'new');
    s.heard(C, 'bob', 'new');
    expect(s.speakAs(C, 'bob', 'new', holdsAll)).toBe('old');
    // …and what it writes to the old address after the move still counts there
    s.heard(C, 'bob', 'old');
    expect(s.speakAs(C, 'bob', 'new', holdsAll)).toBe('old');
    // its own envelope to the new address, read: heard there
    s.spoke('bob', 'new');
    expect(s.speakAs(C, 'bob', 'new', holdsAll)).toBe('new');
    s.heard(C, 'bob', 'new');
    expect(s.speakAs(C, 'bob', 'new', holdsAll)).toBe('new');
  });

  it('an ask-back from a member never heard before leaves it unheard: the current address', () => {
    const s = rekeyed(createSpeakAsHeard(), 'old');
    s.heard(C, 'bob', 'new');
    s.askedBack(C, 'bob', 'new');
    expect(s.speakAs(C, 'bob', 'new', holdsAll)).toBe('new');
    s.spoke('cas', 'new');   // another member's envelope ends nothing of bob's
    s.heard(C, 'bob', 'old');
    expect(s.speakAs(C, 'bob', 'new', holdsAll)).toBe('old');
  });

  it('the receive tells an ask-back from any other envelope: the ask undoes, the member\'s own envelope counts', () => {
    const s = rekeyed(createSpeakAsHeard(), 'old');
    const asks = (p) => p?.asker === 'ab';
    s.heard(C, 'bob', 'old'); s.heard(C, 'bob', 'new');
    s.read({ from: 'bob', to: 'new', payload: { circleId: C, asker: 'ab' } }, asks);
    expect(s.speakAs(C, 'bob', 'new', holdsAll)).toBe('old');
    s.read({ from: 'bob', to: 'new', payload: { circleId: C, text: 'hi' } }, asks);
    expect(s.speakAs(C, 'bob', 'new', holdsAll)).toBe('new');
  });

  it('says which own addresses this device retired, per circle (an ask-back is never answered as one)', () => {
    const s = rekeyed(createSpeakAsHeard(), 'old');
    expect(s.isRetired(C, 'old')).toBe(false);
    s.retired(C, 'old');
    expect([s.isRetired(C, 'old'), s.isRetired(C, 'new'), s.isRetired('other-circle', 'old'), s.isRetired(C, null)]).toEqual([true, false, false, false]);
    s.forget(C);
    expect(s.isRetired(C, 'old')).toBe(false);
  });
});

// One address per persona: a sibling that re-keyed first writes from the self's NEW address to this device's old one. That
// sibling is no member: this device never speaks to its own circle address from an older one (it was refused there as a retired address).
describe('a device never speaks to its own circle address as to a member', () => {
  it('a sibling heard from the current address leaves the current address the one spoken from', () => {
    const s = rekeyed(createSpeakAsHeard(), 'old');
    s.heard(C, 'new', 'old');
    expect(s.speakAs(C, 'new', 'new', holdsAll)).toBe('new');
    expect(s.spokenFromRetired(C, 'new', 'new', holdsAll)).toBe(false);
  });
  it('nor to an address it moved off', () => {
    const s = rekeyed(createSpeakAsHeard(), 'a0', 'a1');
    s.heard(C, 'a1', 'a0');
    expect(s.speakAs(C, 'a1', 'a2', holdsAll)).toBe('a2');
  });
});
