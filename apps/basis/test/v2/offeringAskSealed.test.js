/**
 * A QUESTION ABOUT AN OFFERING NEVER GOES UNSEALED: its typed part names the circle and the offering, which only the two
 * people may read. Where no seal can be made it is not sent; one that arrives unsealed is not handed on as a sealed one.
 */
import { describe, it, expect, vi } from 'vitest';
import { createContactThreadChannel } from '../../src/v2/contactThreadChannel.js';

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
