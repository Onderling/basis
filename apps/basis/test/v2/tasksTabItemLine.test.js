/**
 * A TASK ADDED WITH NO CONNECTION SAYS SO ON THE TASKS TAB. The line under an item follows the item's fan by the item's
 * STORE id (`followItemDelivery`, keyed as the statement names the row). A tasks tab row is a stream row whose own id is
 * `task-<id>`, so asking the line by the row missed every time, and neither shell's tasks tab asked at all: a task added
 * offline said nothing on the phone and on the web (the phone walk, 2026-12-24, ledger L1719). `taskRowItem` is the one
 * key both tabs ask by.
 */
import { describe, it, expect } from 'vitest';
import { EventLog } from '../../src/eventLog.js';
import { createAppDeliveryMap } from '../../src/v2/deliveryState.js';
import { followItemDelivery } from '../../src/v2/itemDelivery.js';
import { buildTaskRows, taskRowItem } from '../../src/v2/taskRows.js';

const C = 'circle:c';

describe('the tasks tab asks the line under a task by the task\'s own id', () => {
  it('a task whose fan was held here shows the waiting line on its tasks tab row', () => {
    const log = new EventLog({ initial: [], muted: [] });
    const items = followItemDelivery({ eventLog: log, deliveryMap: createAppDeliveryMap({ setTimer: () => 1, clearTimer: () => {} }) });
    log.appendSilentEntry({ circleId: C, kind: 'delivery-state', payload: { msgId: 'task:h1', item: '01TASK', state: 'pending' } });
    const [row] = buildTaskRows([{ id: '01TASK', text: 'buy bread', state: 'open' }], { circleId: C });
    const ask = (item) => items.presentationOf(item?.circleId ?? C, item?.id);
    expect(ask(row), 'the stream row\'s own id is not the item\'s').toBe(null);
    expect(ask(taskRowItem(row))?.state).toBe('pending');
  });
});
