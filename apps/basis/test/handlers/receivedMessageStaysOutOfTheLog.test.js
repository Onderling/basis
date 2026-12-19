/**
 * A RECEIVED MESSAGE IS NOT WRITTEN TO THE LOG. A console line stands in the device's system log, where other tools on
 * the device can read it: the router and its handlers say what kind of message came, never who wrote what.
 */
import { describe, it, expect } from 'vitest';
import { makePeerRouter } from '../../src/core/handlers/peerRouter.js';
import { makeHandleCalendarInvite } from '../../src/core/handlers/calendarInvite.js';

const SENDER = 'QbzoZN9mxVYahlxxeBtMpLppRZvzX0M-ZPQK30nYeTM';
const heard = () => {
  const lines = []; const put = (...a) => lines.push(a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '));
  return { logger: { info: put, warn: put, error: put, debug: put }, said: () => lines.join('\n') };
};

describe('a received message stays out of the log', () => {
  it('the router names the kind, not the sender, the text or the name', async () => {
    const { logger, said } = heard(); let got = null;
    const onPeerMessage = makePeerRouter({ logger, handlers: { 'circle-chat-message': (from, p) => { got = p; } } });
    const payload = { subtype: 'circle-chat-message', body: 'see you at eight', actorName: 'Anna' };
    await onPeerMessage({ from: SENDER, payload });
    expect(got).toBe(payload);
    expect(said()).toBe('[peer] received circle-chat-message');
  });
  it('a kind that is no plain word is not repeated, also where nobody takes it', async () => {
    const { logger, said } = heard();
    await makePeerRouter({ logger })({ from: SENDER, payload: { subtype: 'see you at eight, Anna' } });
    expect(said()).not.toMatch(/eight|Anna/);
    expect(said()).not.toContain(SENDER);
  });
  it('a handler that cannot use a message says which field is missing, not what was in it', async () => {
    const { logger, said } = heard();
    const handler = makeHandleCalendarInvite({ logger, callSkill: async () => ({}), addMainBubble: () => {} });
    await makePeerRouter({ logger, handlers: { 'calendar-invite': handler } })({ from: SENDER, payload: { subtype: 'calendar-invite', event: { title: 'Doctor, Friday' } } });
    expect(said()).toMatch(/missing fields/);
    expect(said()).not.toMatch(/Doctor/);
  });
});
