/**
 * A LINE WRITTEN WHILE A RESTORED DEVICE'S HISTORY IS STILL COMING BACK. It is kept and goes out by itself, and the
 * bubble says so: waiting for another member, not "Send failed" and not "Sent". That holds across a restart too: the
 * line is marked in the log, so the next start still knows it and still sends it.
 */
import { describe, it, expect } from 'vitest';
import { AgentIdentity } from '@onderling/core';
import { VaultMemory } from '@onderling/vault';
import { broadcastCircleFanOut } from '@onderling/kring-host';
import { EventLog } from '../../src/eventLog.js';
import { makeChatRail } from '../../src/v2/chatRail.js';
import { MEMBERSHIP_LANE } from '../../src/v2/membershipManifest.js';
import { createAppDeliveryMap, DELIVERY_REASON_LABELS } from '../../src/v2/deliveryState.js';
import { rehydrateDeliveryState } from '../../src/v2/deliverySettings.js';
import en from '../../src/locales/circle.en.json';
import nl from '../../src/locales/circle.nl.json';

const C = 'c1';
const setup = async () => {
  const identity = await AgentIdentity.generate(new VaultMemory());
  const log = new EventLog({ initial: [], muted: [] });
  const hold = { on: true, lanes: null };   // `lanes`: only these are still held
  /** A start of the app on the same log: a new rail, a new delivery map that follows the log. */
  const start = () => {
    const rail = makeChatRail({ eventLog: log, circleIdentityFor: async () => identity, myRef: 'ann', callSkill: async () => null, mayChain: async (_c, lane) => !(hold.on && (!hold.lanes || hold.lanes.includes(lane))) });
    const map = createAppDeliveryMap();
    const { stop } = rehydrateDeliveryState({ eventLog: log, deliveryMap: map, localActor: 'me' });
    return { rail, map, stop };
  };
  const sent = [];
  const write = (app, msgId, text) => {
    const ts = Date.now();
    log.append({ id: msgId, type: 'chat-message', ts, actor: 'me', payload: { circleId: C, text } });   // the shells' optimistic bubble
    return broadcastCircleFanOut({ rawCallSkill: async (_a, _o, args) => { sent.push(args.msgId); return { sent: 1 }; }, circleId: C, msgId, text, ts, deliveryStateMap: app.map, signStatement: (c, m) => app.rail.signEntry(c, m) });
  };
  return { log, hold, start, write, sent };
};

describe('a line written while the history is still coming back', () => {
  it('says what it waits for, sends nothing, and moves on when the hold lifts', async () => {
    const s = await setup(); const app = s.start();
    await s.write(app, 'm1', 'hoi');
    expect([app.map.get('m1'), app.map.reasonOf('m1'), s.sent]).toEqual(['pending', 'circle-history', []]);
    s.hold.on = false;
    const out = await app.rail.signHeld();
    expect(out.map((x) => [x.circleId, x.statement.body.subject])).toEqual([[C, 'm1']]);
    expect([app.map.get('m1'), app.map.reasonOf('m1')]).toEqual(['maybe-received', null]);
    expect(await app.rail.signHeld(), 'a line is handed out once').toEqual([]);
    app.stop();
  });

  it('after a restart it still says so, and still goes out when the hold lifts', async () => {
    const s = await setup(); const before = s.start();
    await s.write(before, 'm1', 'een'); await s.write(before, 'm2', 'twee');
    before.stop();
    const app = s.start();
    expect([app.map.get('m1'), app.map.reasonOf('m1')]).toEqual(['pending', 'circle-history']);
    expect(await app.rail.signHeld(), 'still held: nothing goes').toEqual([]);
    s.hold.on = false;
    expect((await app.rail.signHeld()).map((x) => x.statement.body.subject), 'in the order written').toEqual(['m1', 'm2']);
    expect(app.map.get('m2')).toBe('maybe-received');
    app.stop();
  });

  it('the chat answered before the membership did: it still waits, for the member list may name someone removed since', async () => {
    const s = await setup(); const app = s.start();
    s.hold.lanes = [MEMBERSHIP_LANE];
    await s.write(app, 'm1', 'hoi');
    expect([app.map.get('m1'), app.map.reasonOf('m1'), s.sent]).toEqual(['pending', 'circle-history', []]);
    expect(await app.rail.signHeld()).toEqual([]);
    expect((await app.rail.appendMessage(C, { msgId: 'm2', text: 'ook', actor: 'me' })).statement).toBeNull();
    s.hold.on = false;
    expect((await app.rail.signHeld()).map((x) => x.statement.body.subject)).toEqual(['m1', 'm2']);
    app.stop();
  });

  it('a line that was never meant to leave (no fan asked for it) is not sent when the hold lifts', async () => {
    const s = await setup(); const app = s.start();
    s.log.append({ id: 'bot', type: 'chat-message', ts: Date.now(), actor: 'me', payload: { circleId: C, text: 'alleen voor mij' } });
    s.hold.on = false;
    expect(await app.rail.signHeld()).toEqual([]);
    app.stop();
  });

  it('the reason has its own words in both languages', () => {
    const key = DELIVERY_REASON_LABELS['circle-history'];
    expect(key).toBe('circle.chat.delivery.history_waiting');
    for (const l of [en, nl]) expect(l.chat.delivery.history_waiting.text).toBeTruthy();
  });
});
