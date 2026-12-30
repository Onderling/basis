/**
 * A REPLY IN THE "+" IS A QUOTE FROM THE OTHER THREAD: read when the sheet is shown, never copied into the "+" conversation,
 * so the person's model never gets somebody else's words this way.
 */
import { describe, it, expect } from 'vitest';
import { createPlusDoor } from '../../src/assistant/plusDoor.js';
import { createBotThreads, memoryThreadStore } from '../../src/v2/botThreads.js';
import { circleReplyRows, contactReplyRows, replyFor, replyQuoteWords } from '../../src/v2/passedReply.js';
import { EventLog } from '../../src/eventLog.js';

const t = (k, v) => (v ? `${k} ${JSON.stringify(v)}` : k);
const CARD = { line: '/stuur Bea: ik ben later', message: { text: 'ik ben later' }, to: [{ contactId: 'k-bea', name: 'Bea', ref: 'contact:k-bea' }] };

function make() {
  const eventLog = new EventLog();
  const threads = createBotThreads({ eventLog, store: memoryThreadStore() });
  const store = { bea: [] };
  const door = createPlusDoor({
    threads, threadId: 'plus:me', t, lang: 'nl',
    replyRows: { circle: (id) => circleReplyRows(eventLog, id), contact: async (id) => contactReplyRows(id === 'k-bea' ? store.bea : []) },
  });
  const sent = (to = 'contact:k-bea', card = CARD) => door.exchange({}, async () => ({ error: null, done: 'gone to them' }), card, { to });
  const chat = (actor, text, ts, circleId = 'c1') => eventLog.append({ id: `m-${ts}`, type: 'chat-message', app: 'basis', ts, actor, payload: { kind: 'chat-message', circleId, text } });
  return { door, threads, store, sent, chat };
}

describe('the reply to a line passed on', () => {
  it('is quoted under the turn that sent it: the first one that came in after it', async () => {
    const { door, store, sent } = make();
    await sent();
    const at = door.turns({})[0].passed.at;
    expect(await door.replies({}), 'none yet').toEqual([]);
    store.bea = [
      { origin: 'bot', text: 'van gisteren', ts: at - 5000 },
      { origin: 'user', text: 'ik ben later', ts: at + 1 },
      { origin: 'bot', text: 'en neem brood mee', ts: at + 3000 },
      { origin: 'bot', text: 'is goed', ts: at + 2000 },
    ];
    const [q, ...rest] = await door.replies({});
    expect(replyFor(door.turns({})[0], [q])).toBe(q);
    expect(rest).toEqual([]);
    expect(q).toMatchObject({ at, kind: 'contact', id: 'k-bea', name: 'Bea', text: 'is goed' });
    expect(replyQuoteWords(q, { t }).from).toContain('Bea');
    expect(replyQuoteWords(q, { t }).text).toBe('“is goed”');
  });

  it('never reaches the model: what it remembers of the conversation has no word of it', async () => {
    const { door, threads, store, sent } = make();
    await sent();
    store.bea = [{ origin: 'bot', text: 'geheim van Bea', ts: door.turns({})[0].passed.at + 10 }];
    expect((await door.replies({}))[0].text).toBe('geheim van Bea');
    const model = threads.memory.recent('plus:me');
    expect(model.length).toBeGreaterThan(0);
    expect(model.join('\n')).not.toContain('geheim van Bea');
    expect(JSON.stringify(door.turns({}))).not.toContain('geheim van Bea');
  });

  it('erased in that thread is gone here', async () => {
    const { door, store, sent } = make();
    await sent();
    store.bea = [{ origin: 'bot', text: 'is goed', ts: door.turns({})[0].passed.at + 10 }];
    expect(await door.replies({})).toHaveLength(1);
    store.bea = [];
    expect(await door.replies({})).toEqual([]);
  });

  it('the time it arrived counts, not the clock of who sent it', async () => {
    const { door, store, sent } = make();
    await sent();
    const at = door.turns({})[0].passed.at;
    store.bea = [{ origin: 'bot', text: 'klok loopt achter', ts: at - 60_000, receivedAt: at + 10 }];
    expect((await door.replies({}))[0].text).toBe('klok loopt achter');
  });

  it('a circle: the first line by another member there; not the own one, the assistant\'s, or another circle\'s', async () => {
    const { door, sent, chat } = make();
    await sent('circle:c1', { ...CARD, to: [{ circleId: 'c1', name: 'Thuis' }] });
    const at = door.turns({})[0].passed.at;
    chat('me', 'ik ben later', at + 1); chat('bot', 'een melding', at + 2); chat('k-cor', 'elders', at + 3, 'c2'); chat('k-cor', 'prima', at + 4);
    const [q] = await door.replies({});
    expect(q).toMatchObject({ kind: 'circle', id: 'c1', name: 'Thuis', text: 'prima' });
    expect(replyQuoteWords(q, { t }).from).toContain('plus_reply_circle');
  });

  it('a line that did not go, or another card, leaves nothing to answer', async () => {
    const { door } = make();
    await door.exchange({}, async () => ({ error: 'not-sent' }), CARD, { to: 'contact:k-bea' });
    await door.exchange({}, async () => ({ done: 'made' }), { line: 'x', to: [{ circleId: 'c1' }] }, { to: 'c1' });
    expect(door.turns({}).every((x) => !x.passed)).toBe(true);
  });
});
