/**
 * THE LINE UNDER AN ITEM, on the phone (web: itemDeliveryLine.js). The inbound wiring composes the shared follower over
 * the ONE log and the ONE delivery map; a screen asks for an item's line and is told when one moves. Every phone item
 * surface paints it with the one component (the screens have no render tests: the pin holds them to it).
 */
// @reads-source
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { EventLog } from '../../basis/src/eventLog.js';
import { createAppDeliveryMap } from '../../basis/src/v2/deliveryState.js';
import { followItemDelivery } from '../../basis/src/v2/itemDelivery.js';
import { setItemDelivery, itemDeliveryOf, watchItemDelivery } from '../src/core/itemDelivery.js';

const C = 'circle:c';
const entry = (state) => ({ circleId: C, kind: 'delivery-state', payload: { msgId: 'task:h1', item: 'item-1', state } });

describe('the phone composes the item line once and tells its screens', () => {
  it('an item that waits has its line; a screen is told when it moves, and it goes when the copy goes out', () => {
    const log = new EventLog({ initial: [], muted: [] });
    const map = createAppDeliveryMap({ setTimer: () => 1, clearTimer: () => {} });
    setItemDelivery(followItemDelivery({ eventLog: log, deliveryMap: map }));
    let told = 0; const stop = watchItemDelivery(() => { told += 1; });
    told = 0;
    log.appendSilentEntry(entry('pending'));
    expect(itemDeliveryOf(C, { id: 'item-1' })).toMatchObject({ state: 'pending', labelKey: 'circle.chat.delivery.pending' });
    expect(itemDeliveryOf(null, { id: 'item-1', circleId: C })?.state).toBe('pending');   // a row that names its circle
    expect(told).toBeGreaterThan(0);
    map.set('task:h1', 'maybe-received');   // the held copy went out (onHeldSent)
    expect(itemDeliveryOf(C, { id: 'item-1' })).toBe(null);
    stop(); setItemDelivery(null);
  });
});

describe('every phone item surface paints the one line', () => {
  const src = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');
  it('the list screen, the circle screen\'s item blocks and the noticeboard use ItemDeliveryLine with the shared line', () => {
    expect(src('screens/v2/CircleListScreen.js')).toMatch(/buildScreenModel\(\{ \.\.\.shared, query, activeCategories, deliveryOf \}\)/);
    expect(src('screens/v2/CircleListScreen.js')).toMatch(/<ItemDeliveryLine presentation=\{row\.delivery/);
    const screen = src('screens/v2/CircleScreenView.js');
    expect(screen.match(/<ItemDeliveryLine presentation=\{deliveryOf\?\.\(/g)?.length).toBe(5);   // noticeboard, lists, items, tasks, agenda
    expect(src('screens/v2/CircleNoticeboard.js')).toMatch(/<ItemDeliveryLine presentation=\{deliveryOf\(p\)\}/);
    expect(src('core/phoneInboundWiring.js')).toMatch(/setItemDelivery\(followItemDelivery\(\{ eventLog, deliveryMap: deliveryStateMap \}\)\)/);
  });
});
