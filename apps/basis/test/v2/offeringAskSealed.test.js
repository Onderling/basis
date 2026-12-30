/**
 * A QUESTION ABOUT AN OFFERING NEVER GOES UNSEALED: its typed part names the circle and the offering, which only the two
 * people may read. Where no seal can be made it is not sent; one that arrives unsealed is not handed on as a sealed one.
 */
import { describe, it, expect, vi } from 'vitest';
import { createContactThreadChannel } from '../../src/v2/contactThreadChannel.js';
import { createOfferingAskSides } from '../../src/v2/offeringAskTurn.js';

const Q = { circleId: 'k1', offering: 'fietsen maken', id: 'q1' };
function channel({ sealFor = null, openFor = null, ...o } = {}) {
  const sendToPeer = vi.fn(async () => ({ delivered: true }));
  const asks = { arrived: vi.fn(async () => ({})), isMemberQuestion: vi.fn(async () => false), sendWith: vi.fn() };
  return { ch: createContactThreadChannel({ sendToPeer, sealFor, openFor, offeringAsks: asks, ...o }), sendToPeer, asks };
}
const send = (ch, more) => ch.sendTurn({ peerAddr: 'addr-ann', threadId: 'pk-ann', text: 'Kan het?', inCircle: 'k1', ...more }).sent;

describe('sending', () => {
  it.each([
    ['no seal can be made', async () => null],
    ['sealing fails', async () => { throw new Error('no key'); }],
    ['this device cannot seal', null],
  ])('%s: refused, nothing on the wire', async (_n, sealFor) => {
    const { ch, sendToPeer } = channel({ sealFor });
    expect(await send(ch, { offeringAsk: Q })).toMatchObject({ refused: 'unsealed', delivered: false });
    expect(await send(ch, { offeringAnswer: { id: 'q1', verdict: 'accept' } })).toMatchObject({ refused: 'unsealed' });
    expect(sendToPeer).not.toHaveBeenCalled();
  });
  it('sealed: it goes, and the typed part is inside the seal only', async () => {
    const { ch, sendToPeer } = channel({ sealFor: async () => ({ sealed: 'BOX' }) });
    await send(ch, { offeringAsk: Q });
    expect(sendToPeer).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(sendToPeer.mock.calls[0][1])).not.toMatch(/fietsen/);
  });
});

describe('arriving', () => {
  const arrive = async (payload, o) => {
    const { ch, asks } = channel(o);
    const onTurn = vi.fn();
    const handler = ch.messageHandler(onTurn);
    await handler('addr-ann', { subtype: 'contact-msg', messageId: 'm1', text: 'Kan het?', ts: 1, ...payload }, { to: 'addr-me' });
    return asks.arrived.mock.calls.map(([m]) => m.sealed);
  };
  it('the list is told whether it came sealed', async () => {
    expect(await arrive({ offeringAsk: Q })).toEqual([false]);
    expect(await arrive({ text: '', sealed: { sealed: 'BOX' } }, { openFor: async () => ({ text: 'Kan het?', offeringAsk: Q }) })).toEqual([true]);
  });
});

describe('a member\'s question the door drops', () => {
  const compose = (isQuestion) => {
    const messageRequests = {
      isKnown: () => false, isBlocked: () => false, placesAddress: async () => true, isMember: async () => true,
      policy: async () => 'request', hold: async () => ({ held: true }), onCircleChanged: () => {},
    };
    const asks = { arrived: vi.fn(async () => ({})), isMemberQuestion: vi.fn(async () => isQuestion), undelivered: vi.fn(async () => true), sendWith: vi.fn() };
    const ch = createContactThreadChannel({ sendToPeer: vi.fn(async () => ({ delivered: true })), messageRequests, offeringAsks: asks });
    const handler = ch.messageHandler(vi.fn());
    const arrive = (text) => handler('addr-ann', { subtype: 'contact-msg', messageId: `m-${text.length}`, text, ts: 1, offeringAsk: Q }, { to: 'addr-me' });
    return { arrive, asks };
  };
  it('is told to its sender as not delivered; one that got in is not', async () => {
    const c = compose(true);
    await c.arrive('x'.repeat(17 * 1024));   // past the size every turn is held to
    await vi.waitFor(() => expect(c.asks.undelivered).toHaveBeenCalledTimes(1));
    expect(c.asks.undelivered.mock.calls[0][0]).toMatchObject({ fromAddr: 'addr-ann', to: 'addr-me', offeringAsk: Q });
    await c.arrive('Kan het?');
    expect(c.asks.undelivered).toHaveBeenCalledTimes(1);
  });
  it('a turn that is no member\'s question is not answered at all', async () => {
    const c = compose(false);
    await c.arrive('x'.repeat(17 * 1024));
    expect(c.asks.undelivered).not.toHaveBeenCalled();
  });
});

// THE ANSWER IS A NOTICE, NOT A TURN: answering with a stored turn counted the asker as written to, so
// the door let on everything they sent after it. Real sides, a real store: the next plain turn is still held.
describe('telling a member their question was not delivered', () => {
  const compose = () => {
    const items = [];
    const itemStore = { addItems: vi.fn(async (d) => { const p = d.map((x, i) => ({ id: `id-${items.length + i}`, addedAt: 1, ...x })); items.push(...p); return p; }), listOpen: vi.fn(async () => items.slice()) };
    const hold = vi.fn(async () => ({ held: true }));
    const messageRequests = { isKnown: () => false, isBlocked: () => false, placesAddress: async () => true, isMember: async () => false, policy: async () => 'request', hold, onCircleChanged: () => {} };
    const sides = createOfferingAskSides({
      asks: () => ({}), myAddressIn: (c) => (c === 'k1' ? 'addr-me' : null), myCircles: async () => ['k1'],
      memberIn: async (c, who) => (who === 'addr-ann' ? { webid: 'pk-ann', circleAddress: 'addr-ann' } : null),
      personaIn: () => 'default', driversOf: async () => ({}), policyOf: async () => ({ perContext: {} }),
      acceptWords: (x) => x, declineWords: (x) => x, undeliveredWords: (x) => `niet bezorgd: ${x}`, canSeal: async () => true,
    });
    const undelivered = vi.fn((m) => sides.undelivered(m));
    const sendToPeer = vi.fn(async () => ({ delivered: true }));
    const ch = createContactThreadChannel({ sendToPeer, itemStore, messageRequests, offeringAsks: { ...sides, undelivered }, sealFor: async () => ({ sealed: 'BOX' }) });
    const handler = ch.messageHandler(vi.fn());
    const arrive = (id, text, more = { offeringAsk: Q }) => handler('addr-ann', { subtype: 'contact-msg', messageId: id, text, ts: 1, ...more }, { to: 'addr-me' });
    return { arrive, hold, items, sendToPeer, undelivered };
  };
  const big = 'x'.repeat(17 * 1024);   // past the size every turn is held to

  it('goes sealed to their address in the circle, stores no turn, and their next plain turn is still held', async () => {
    const c = compose();
    await c.arrive('m1', big);
    await vi.waitFor(() => expect(c.sendToPeer).toHaveBeenCalledTimes(1));
    expect(c.sendToPeer.mock.calls[0][0]).toBe('addr-ann');
    expect(c.sendToPeer.mock.calls[0][2]).toEqual({ circleId: 'k1' });
    expect(JSON.stringify(c.sendToPeer.mock.calls[0][1])).not.toMatch(/fietsen|niet bezorgd/);
    expect(c.items, 'no thread turn').toEqual([]);
    await c.arrive('m2', 'hoi', {});
    expect(c.hold, 'not counted as written to').toHaveBeenCalledTimes(1);
  });

  it('a question delivered twice is decided once: the repeat tells nothing', async () => {
    const c = compose();
    await c.arrive('m1', 'Kan het?');
    await c.arrive('m1', 'Kan het?');
    await new Promise((r) => setTimeout(r, 5));
    expect(c.undelivered).not.toHaveBeenCalled();
    expect(c.sendToPeer).not.toHaveBeenCalled();
  });

  it('told once per question: the same question sent again is not told twice', async () => {
    const c = compose();
    await c.arrive('m1', big);
    await c.arrive('m2', big);
    await vi.waitFor(() => expect(c.sendToPeer).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 5));
    expect(c.sendToPeer).toHaveBeenCalledTimes(1);
  });

  it('an earlier refused turn of theirs never silences the notice for a question', async () => {
    const c = compose();
    await c.arrive('m0', big, {});   // a plain turn, too large: refused, and the door tells that sender once
    await c.arrive('m1', big);       // then a question, too large
    await vi.waitFor(() => expect(c.sendToPeer).toHaveBeenCalledTimes(1));
  });

  it('each of two questions refused is told', async () => {
    const c = compose();
    await c.arrive('m1', big);
    await c.arrive('m2', big, { offeringAsk: { ...Q, id: 'q2' } });
    await vi.waitFor(() => expect(c.sendToPeer).toHaveBeenCalledTimes(2));
  });
});

describe('the notice itself', () => {
  it('goes to nobody on the block list', async () => {
    const sendWith = vi.fn();
    const sendToPeer = vi.fn(async () => ({ delivered: true }));
    const messageRequests = { isKnown: () => false, isBlocked: async (k) => k === 'addr-ann', placesAddress: async () => true, policy: async () => 'request', hold: async () => ({ held: true }), onCircleChanged: () => {} };
    createContactThreadChannel({ sendToPeer, messageRequests, sealFor: async () => ({ sealed: 'BOX' }), offeringAsks: { arrived: vi.fn(), isMemberQuestion: vi.fn(), sendWith } });
    const sendNotice = sendWith.mock.calls[0][1];
    const answer = { id: 'q1', verdict: 'undelivered', offering: 'fietsen maken' };
    expect(await sendNotice({ peerAddr: 'addr-ann', threadId: 'pk-ann', inCircle: 'k1', text: 'x', offeringAnswer: answer })).toEqual({ refused: 'blocked' });
    expect(sendToPeer).not.toHaveBeenCalled();
    expect(await sendNotice({ peerAddr: 'addr-bob', threadId: 'pk-bob', inCircle: 'k1', text: 'x', offeringAnswer: answer })).toEqual({ delivered: true });
  });
});
