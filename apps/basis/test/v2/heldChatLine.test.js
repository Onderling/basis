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
import { createHistoryMirror } from '../../src/v2/historyMirror.js';
import { rehydrateDeliveryState } from '../../src/v2/deliverySettings.js';
import en from '../../src/locales/circle.en.json';
import nl from '../../src/locales/circle.nl.json';

const C = 'c1';
const setup = async () => {
  const identity = await AgentIdentity.generate(new VaultMemory());
  const log = new EventLog({ initial: [], muted: [] });
  const hold = { on: true, lanes: null, address: null };   // `lanes`: only these are still held
  /** A start of the app on the same log: a new rail, a new delivery map that follows the log. */
  const start = () => {
    const rail = makeChatRail({ eventLog: log, circleIdentityFor: async () => identity, myRef: 'ann', callSkill: async () => null, cannotSpeakIn: async () => hold.address, mayChain: async (_c, lane) => !(hold.on && (!hold.lanes || hold.lanes.includes(lane))) });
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

  /** The chain as the log holds it: each line signed once, and no statement with two children. */
  const chainOf = (s, handedOut) => {
    const inLog = s.log.query({}).filter((e) => e.payload?.statement).map((e) => e.payload.statement.body);
    const hashes = new Map();
    for (const b of [...inLog, ...handedOut.map((x) => x.statement.body)]) hashes.set(b.subject, (hashes.get(b.subject) ?? new Set()).add(b.hash));
    const parents = inLog.map((b) => b.parentHash ?? null);
    return { twice: [...hashes].filter(([, h]) => h.size > 1).map(([m]) => m), forked: parents.length - new Set(parents).size };
  };
  const later = async (ticks) => { for (let i = 0; i < ticks; i += 1) await null; };

  it('two lanes answer at once: each line is signed once, in one chain, and handed out once', async () => {
    for (let stagger = 0; stagger <= 15; stagger += 1) {
      const s = await setup(); const app = s.start();
      for (const m of ['m1', 'm2', 'm3']) await s.write(app, m, m);
      s.hold.on = false;
      const [a, b] = await Promise.all([app.rail.signHeld(), later(stagger).then(() => app.rail.signHeld())]);
      expect(chainOf(s, [...a, ...b]), `the second run ${stagger} ticks later`).toEqual({ twice: [], forked: 0 });
      expect([...a, ...b].map((x) => x.statement.body.subject).sort(), `handed out, ${stagger} ticks later`).toEqual(['m1', 'm2', 'm3']);
      app.stop();
    }
  });

  it('a tap on "send again" while the kept lines are being signed: still one statement for the line', async () => {
    for (let stagger = 0; stagger <= 15; stagger += 1) {
      const s = await setup(); const app = s.start();
      for (const m of ['m1', 'm2', 'm3']) await s.write(app, m, m);
      s.hold.on = false;
      const [out, again] = await Promise.all([app.rail.signHeld(), later(stagger).then(() => app.rail.signEntry(C, 'm2'))]);
      expect(chainOf(s, [...out, { statement: again }]), `the tap ${stagger} ticks later`).toEqual({ twice: [], forked: 0 });
      app.stop();
    }
  });

  it('stays on the device that wrote it until it is signed: not in the person\'s mirror, and refused if one brings it', async () => {
    const s = await setup(); const app = s.start();
    await s.write(app, 'm1', 'hoi');
    const pod = new Map();
    const source = { read: async (k) => pod.get(k) ?? null, write: async (k, v) => { pod.set(k, v); }, list: async (p) => [...pod.keys()].filter((k) => k.startsWith(p)) };
    const inPod = () => [...pod].filter(([k]) => /batch-/.test(k)).flatMap(([, v]) => JSON.parse(v).entries).filter((e) => e.id === 'm1');
    const mirror = createHistoryMirror({ eventLog: s.log, source, flushMs: 1 });
    await mirror.start();
    expect(inPod(), 'held: not mirrored').toEqual([]);
    const held = s.log.query({}).find((e) => e.id === 'm1');
    expect(held.payload.heldFor).toBe('circle-history');
    expect(app.rail.checkEntry(held), 'a held line from elsewhere does not land: this device would sign it too').toBe(false);
    s.hold.on = false;
    await app.rail.signHeld();
    await mirror.stop();
    expect(inPod().map((e) => [!!e.payload.statement?.sig, e.payload.heldFor]), 'signed: mirrored').toEqual([[true, undefined]]);
    app.stop();
  });

  it('the address is retired after the history came back: the words change, and the line goes once the address moved', async () => {
    const s = await setup(); const app = s.start();
    await s.write(app, 'm1', 'hoi');
    s.hold.on = false; s.hold.address = 'retire-first';
    expect(await app.rail.signHeld(), 'no member takes a line from a retired address').toEqual([]);
    expect([app.map.get('m1'), app.map.reasonOf('m1')]).toEqual(['pending', 'retire-first']);
    expect((await app.rail.appendMessage(C, { msgId: 'm2', text: 'ook', actor: 'me' })).entry.payload.heldFor).toBe('retire-first');
    app.stop();
    const again = s.start();
    expect([again.map.get('m1'), again.map.reasonOf('m1')], 'after a restart').toEqual(['pending', 'retire-first']);
    s.hold.address = null;
    expect((await again.rail.signHeld()).map((x) => x.statement.body.subject)).toEqual(['m1', 'm2']);
    expect(again.map.get('m1')).toBe('maybe-received');
    again.stop();
  });

  it('each reason has its own words in both languages', () => {
    for (const [reason, word] of [['circle-history', 'history_waiting'], ['retire-first', 'retire_waiting'], ['history-or-retire', 'history_or_retire_waiting'], ['address-moving', 'address_waiting']]) {
      expect(DELIVERY_REASON_LABELS[reason]).toBe(`circle.chat.delivery.${word}`);
      for (const l of [en, nl]) expect(l.chat.delivery[word].text).toBeTruthy();
    }
  });
});
