/**
 * AN ITEM WRITTEN WITHOUT A CONNECTION DOES NOT LOOK SENT. A list item, a task or a noticeboard post rides the items
 * lane's fan; with no connection every copy is held on this device. The sender's memory says the fan's outcome on the
 * log, every shell follows the log, and the item's line uses the chat bubble's words: waiting while it is still here,
 * nothing once it has left. One line for every item surface.
 */
import { describe, it, expect } from 'vitest';
import { EventLog } from '../../src/eventLog.js';
import { createLateRecipientWaits } from '../../src/core/agent/lateRecipientWaits.js';
import { createAppDeliveryMap } from '../../src/v2/deliveryState.js';
import { makeGiveUpConsumers } from '../../src/v2/deliveryGiveUp.js';
import { followItemDelivery, ITEM_FAN } from '../../src/v2/itemDelivery.js';

const C = 'circle:c';
const MEMBERS = ['bea', 'cor'];

function device({ deviceLog = new EventLog({ initial: [], muted: [] }) } = {}) {
  const now = { bea: 'written', cor: 'written' };
  let fire = null;
  const map = createAppDeliveryMap({ setTimer: (fn) => { fire = fn; return 1; }, clearTimer: () => { fire = null; } });
  const items = followItemDelivery({ eventLog: deviceLog, deliveryMap: map });
  let waits = null;
  const callSkill = async (_app, op, args) => {
    if (op === 'listGroupMembers') return { members: MEMBERS.map((webid) => ({ webid, circleAddress: `${webid}-addr` })) };
    if (op !== ITEM_FAN) return {};
    await waits.contentFanStarts(op, args);
    const to = MEMBERS.filter((m) => !args.only || args.only.includes(m));
    const outcomes = to.map((webid) => ({ webid, addr: `${webid}-addr`, outcome: now[webid] }));
    const out = { sent: to.length, attempted: to.length, errors: [], outcomes };
    waits.contentFanEnded(op, args, out);
    return out;
  };
  waits = createLateRecipientWaits({ deviceLog, callSkill, circleAddressFor: () => 'my-addr', circleSelfRef: () => 'me', myKey: () => 'my-key', canTell: () => true });
  /** What the items emitter does: one signed statement of the row, fanned under `task:<hash>`. */
  const write = (itemId, hash, extra = {}) => callSkill('pinboard', ITEM_FAN, {
    groupId: C, msgId: `task:${hash}`, ts: 1, ...extra,
    event: { body: { hash, kind: 'snapshot', subject: itemId, payload: { item: { id: itemId } } }, sig: 's' },
  });
  return { now, map, items, write, deviceLog, wait: () => fire?.(), giveUp: makeGiveUpConsumers({ deliveryMap: map, onWarn: () => {} }) };
}

describe('the line under an item: written with no connection, it waits; once it left, nothing', () => {
  it('every copy held here: the item says it is sending, then that it waits for a connection', async () => {
    const d = device(); d.now.bea = 'held:unreachable'; d.now.cor = 'held:unreachable';
    await d.write('item-1', 'h1');
    expect(d.items.presentationOf(C, 'item-1')).toMatchObject({ state: 'pending', labelKey: 'circle.chat.delivery.pending' });
    d.wait();   // the app map's delay ran out with the copies still here
    expect(d.items.presentationOf(C, 'item-1')).toMatchObject({ state: 'pending', labelKey: 'circle.chat.delivery.waiting_for_connection' });
  });

  it('the held copy goes out (the flush reports it): the line goes', async () => {
    const d = device(); d.now.bea = 'held:unreachable'; d.now.cor = 'held:unreachable';
    await d.write('item-1', 'h1');
    d.giveUp.onHeldSent({ msgId: 'task:h1' });
    expect(d.items.presentationOf(C, 'item-1')).toBe(null);
  });

  it('a fan that left (written): no line at all; an item nobody wrote here: none', async () => {
    const d = device();
    await d.write('item-1', 'h1');
    expect(d.items.presentationOf(C, 'item-1')).toBe(null);
    expect(d.items.presentationOf(C, 'item-other')).toBe(null);
  });

  it('the newest write of an item speaks for it: an edit that left clears an older one that waits', async () => {
    const d = device(); d.now.bea = 'held:unreachable'; d.now.cor = 'held:unreachable';
    await d.write('item-1', 'h1');
    d.now.bea = 'written'; d.now.cor = 'written';
    await d.write('item-1', 'h2');
    expect(d.items.presentationOf(C, 'item-1')).toBe(null);
  });

  it('a re-tell to late members alone does not move the item\'s line', async () => {
    const d = device(); d.now.bea = 'held:unreachable'; d.now.cor = 'held:unreachable';
    await d.write('item-1', 'h1');
    d.now.bea = 'written';
    await d.write('item-1', 'h1', { only: ['bea'] });
    expect(d.items.presentationOf(C, 'item-1')).toMatchObject({ state: 'pending' });
  });

  it('a restart reads it back from the log: the item still waits', async () => {
    const d = device(); d.now.bea = 'held:unreachable'; d.now.cor = 'held:unreachable';
    await d.write('item-1', 'h1');
    const again = device({ deviceLog: d.deviceLog });
    expect(again.items.presentationOf(C, 'item-1')).toMatchObject({ state: 'pending' });
  });

  it('a watcher hears which item\'s line changed: when it starts to wait, and when its copy goes out', async () => {
    const d = device(); d.now.bea = 'held:unreachable'; d.now.cor = 'held:unreachable';
    const heard = []; d.items.subscribe((circleId, itemId) => heard.push(`${circleId}|${itemId}`));
    await d.write('item-1', 'h1');
    expect(heard).toContain(`${C}|item-1`);
    heard.length = 0;
    d.giveUp.onHeldSent({ msgId: 'task:h1' });
    expect(heard).toEqual([`${C}|item-1`]);
  });
});
