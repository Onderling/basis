/**
 * A REFUSED CHAT LINE THAT IS TOLD AGAIN MOVES ITS BUBBLE, as a tap on retry does: from failed to maybe-received, never
 * further without a receipt, and only when nobody's copy is refused any more. The sender's memory says it on the log, the
 * bubble's map follows the log.
 */
import { describe, it, expect } from 'vitest';
import { EventLog } from '../src/eventLog.js';
import { createLateRecipientWaits } from '../src/core/agent/lateRecipientWaits.js';
import { createAppDeliveryMap } from '../src/v2/deliveryState.js';
import { rehydrateDeliveryState } from '../src/v2/deliverySettings.js';
import { makeGiveUpConsumers } from '../src/v2/deliveryGiveUp.js';
import { classifyFanOut, fanOutReason } from '@onderling/kring-host/circleBroadcast';

const OP = 'broadcastCircleChatStatement';
const C = 'circle:c';
const MEMBERS = ['bea', 'cor'];

/** A sender whose fan gives each member the outcome `now` names for them; the bubble is marked as the fan-out marks it. */
function sender() {
  const now = { bea: 'written', cor: 'written' };
  const deviceLog = new EventLog({ initial: [], muted: [] });
  const map = createAppDeliveryMap();
  rehydrateDeliveryState({ eventLog: deviceLog, deliveryMap: map, localActor: 'me' });
  const states = []; map.subscribe((_id, s) => states.push(s));
  let waits = null;
  const callSkill = async (_app, op, args) => {
    if (op === 'listGroupMembers') return { members: MEMBERS.map((webid) => ({ webid, circleAddress: `${webid}-addr` })) };
    if (op !== OP) return {};
    await waits.contentFanStarts(op, args);
    const to = MEMBERS.filter((m) => !args.only || args.only.includes(m));
    const outcomes = to.map((webid) => ({ webid, ...(now[webid] === 'no-address' ? {} : { addr: `${webid}-addr` }), outcome: now[webid] }));
    const bad = outcomes.filter((o) => o.outcome !== 'written' && !o.outcome.startsWith('held'));
    const out = { sent: to.length - bad.length, attempted: to.length, outcomes, errors: bad.map((o) => ({ webid: o.webid, reason: o.outcome === 'no-address' ? 'recipient-pubkey-unknown' : o.outcome })) };
    waits.contentFanEnded(op, args, out);
    return out;
  };
  waits = createLateRecipientWaits({ deviceLog, callSkill, circleAddressFor: () => 'my-addr', circleSelfRef: () => 'me', myKey: () => 'my-key', canTell: () => true });
  const event = { body: { hash: 'h1', kind: 'chat-message' }, sig: 's' };
  const write = async () => {   // what a shell's send, and a tap on retry, do
    map.set('m1', 'pending');
    const r = await callSkill('pinboard', OP, { groupId: C, event, msgId: 'm1', ts: 1 });
    const reason = fanOutReason(r);
    map.set('m1', classifyFanOut(r), reason ? { reason } : undefined);
  };
  const drop = async (who, reason) => {
    makeGiveUpConsumers({ deliveryMap: map, onWarn: () => {} }).onHoldDropped({ addr: `${who}-addr`, msgId: 'm1', reason });
    if (reason === 'peer-unreachable') await waits.lateRecipients.heldRefused({ addr: `${who}-addr`, payload: { subtype: 'circle-chat-statement', circleId: C, msgId: 'm1', event } });
  };
  return { now, map, states, write, drop, back: (who) => waits.lateRecipients.reinstated(`${who}-addr`) };
}

describe('the bubble of a refused line that is told again', () => {
  it('refused, then told again: from failed, through sending, to maybe-received', async () => {
    const s = sender(); s.now.bea = 'peer-unreachable';
    await s.write();
    expect(s.map.get('m1')).toBe('failed');
    s.now.bea = 'written'; s.states.length = 0;
    await s.back('bea');
    expect(s.states).toEqual(['pending', 'maybe-received']);
    expect(s.map.reasonOf('m1')).toBe(null);
  });

  it('held, dropped as the sender gave up, told again: the same', async () => {
    const s = sender(); s.now.bea = 'held';
    await s.write(); await s.drop('bea', 'peer-unreachable');
    expect(s.map.get('m1')).toBe('failed');
    s.now.bea = 'written';
    await s.back('bea');
    expect(s.map.get('m1')).toBe('maybe-received');
  });

  it('still refused for another member: stays failed, until their copy goes too', async () => {
    const s = sender(); s.now.bea = 'peer-unreachable'; s.now.cor = 'peer-unreachable';
    await s.write();
    s.now.bea = 'written';
    await s.back('bea');
    expect(s.map.get('m1')).toBe('failed');
    s.now.cor = 'written';
    await s.back('cor');
    expect(s.map.get('m1')).toBe('maybe-received');
  });

  it('refused again when told again: stays failed', async () => {
    const s = sender(); s.now.bea = 'peer-unreachable';
    await s.write(); await s.back('bea');
    expect(s.map.get('m1')).toBe('failed');
  });

  it('another member\'s copy failed for a reason nobody tells again: stays failed, and a tap on retry still moves it', async () => {
    for (const why of ['threw', 'no-address']) {
      const s = sender(); s.now.bea = 'peer-unreachable'; s.now.cor = why;
      await s.write(); s.now.bea = 'written';
      await s.back('bea');
      expect(s.map.get('m1'), why).toBe('failed');
      s.now.cor = 'written';
      await s.write();
      expect(s.map.get('m1'), why).toBe('maybe-received');
    }
  });

  it('another member\'s held copy ran out of time: stays failed', async () => {
    const s = sender(); s.now.bea = 'peer-unreachable'; s.now.cor = 'held';
    await s.write(); await s.drop('cor', 'expired');
    s.now.bea = 'written';
    await s.back('bea');
    expect(s.map.get('m1')).toBe('failed');
  });

  it('a receipt that came meanwhile is never lowered', async () => {
    const s = sender(); s.now.bea = 'peer-unreachable';
    await s.write();
    s.map.set('m1', 'pending'); s.map.set('m1', 'stored');
    s.now.bea = 'written';
    await s.back('bea');
    expect(s.map.get('m1')).toBe('stored');
  });
});
