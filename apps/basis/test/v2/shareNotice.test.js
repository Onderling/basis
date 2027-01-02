/**
 * BEFORE THE FIRST LINE A PERSON SHARES IN A CIRCLE, the conversation says what sharing is: the members can copy it and
 * pass it on, and Basis cannot take it back. Until then it stands at the foot of any circle they open; once they shared,
 * it stays right before that first line, in that circle alone. To that person alone, read from the log through the
 * projection both shells paint (`chatRows`).
 */
import { describe, it, expect } from 'vitest';
import { chatRows } from '../../src/v2/circleStream.js';
import { SHARE_NOTICE_KEY } from '../../src/v2/shareNotice.js';
import { EventLog } from '../../src/eventLog.js';
import { appendCircleLine } from '../../src/v2/circleLine.js';
import en from '../../src/locales/circle.en.json' with { type: 'json' };
import nl from '../../src/locales/circle.nl.json' with { type: 'json' };

const ME = 'ref-me';
const t = (key) => key;
/** A line as the chat rail keeps it: the entry with its signed statement. */
const line = (id, circleId, author, ts) => ({ id, ts, type: 'chat-message', actor: author === ME ? 'me' : author, app: 'basis',
  payload: { circleId, kind: 'chat-message', scope: 'circle', text: id, statement: { body: { kind: 'chat', payload: { authorRef: author } } } } });
const notices = (events, circleId, extra = {}) => chatRows({ events, circleId, viewerId: ME, t, ...extra })
  .filter((r) => r.event?.payload?.text === SHARE_NOTICE_KEY);

describe('what you share can be copied: said once, before the first line', () => {
  it('before anything was shared, it stands at the foot of the open circle, under what others wrote', () => {
    const events = [line('a', 'Kring 1', 'ref-bea', 10)];
    const rows = chatRows({ events, circleId: 'Kring 1', viewerId: ME, t });
    expect(rows.map((r) => r.event.payload.text), 'newest first').toEqual([SHARE_NOTICE_KEY, 'a']);
    expect(notices([], 'Kring 2'), 'an empty circle says it too').toHaveLength(1);
  });

  it('once shared, it stands right before the first line the person shared, and in no other circle', () => {
    const events = [line('c', 'Kring 2', ME, 30), line('b', 'Kring 1', ME, 20), line('a', 'Kring 1', 'ref-bea', 10)];
    const rows = chatRows({ events, circleId: 'Kring 1', viewerId: ME, t });
    expect(rows.map((r) => r.event.payload.text), 'newest first').toEqual(['b', SHARE_NOTICE_KEY, 'a']);
    expect(notices(events, 'Kring 2')).toEqual([]);
  });

  it('a second line says nothing more, and the row keeps its id', () => {
    const one = notices([line('b', 'Kring 1', ME, 20)], 'Kring 1');
    const two = notices([line('d', 'Kring 1', ME, 40), line('b', 'Kring 1', ME, 20)], 'Kring 1');
    expect(two.map((r) => r.id)).toEqual(one.map((r) => r.id));
    expect(two).toHaveLength(1);
  });

  it('is for the person alone: a bot line scoped to them, and a line of somebody else does not settle it', () => {
    const [before] = notices([line('a', 'Kring 1', 'ref-bea', 10)], 'Kring 1');
    const [after] = notices([line('b', 'Kring 1', ME, 20)], 'Kring 1');
    expect(before.id).not.toBe(after.id);
    expect([after.actor, after.event.payload.scope]).toEqual(['bot', 'self']);
  });

  it('a command typed in the composer shares nothing, so the line still waits for the first share', () => {
    const log = new EventLog({ initial: [], muted: [] });
    appendCircleLine({ eventLog: log, circleId: 'Kring 1', text: '/lijst' });   // the bubble alone: no statement was signed
    expect(notices(log.query({}), 'Kring 1').map((r) => r.id)).toEqual(notices([], 'Kring 1').map((r) => r.id));
  });

  it('is not one of the lines a person can switch off', () => {
    expect(notices([line('b', 'Kring 1', ME, 20)], 'Kring 1', { wants: () => false })).toHaveLength(1);
  });

  it('has its words in both languages', () => {
    const at = (b) => SHARE_NOTICE_KEY.split('.').slice(1).reduce((o, k) => o?.[k], b);
    expect(at(en).text).toBe('What you share in a circle, its members can copy and pass on. Basis cannot take it back.');
    expect(at(nl).text).toBe('Wat je in een kring deelt, kunnen de leden kopiëren en doorgeven. Basis kan het niet terughalen.');
  });
});
