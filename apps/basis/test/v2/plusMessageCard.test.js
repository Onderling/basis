// @reads-source
/**
 * A MESSAGE TO THE CIRCLE FROM THE "+" (Frits 2026-12-23): "stuur een bericht naar de kring: ik ben later" is read without a
 * model and offered as a card, always: a message reaches everyone. Its yes hands the words to the one send a circle's
 * composer uses (`sendCircleLine`: the chat line appended to the device log, then fanned as a signed statement). The
 * card's yes is `passLine` (passLine.test.js), whose circle half is that send.
 */
import { describe, it, expect, vi } from 'vitest';
import { plusLineOutcome, plusCardWords, plusCardCommands } from '../../src/v2/vandaagPlus.js';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sendCircleLine, appendCircleLine, fanCircleLine } from '../../src/v2/circleLine.js';

const circles = [{ id: 'c1', name: 'Thuis', lists: [], manifestsByOrigin: {} }, { id: 'c2', name: 'Werk', lists: [], manifestsByOrigin: {} }];

describe('the "+" reads a message to the circle and offers it as a card', () => {
  it('the words after the lead are the message; every circle is a place to send it, none at once', () => {
    for (const [line, text] of [
      ['stuur een bericht naar de kring: ik ben later', 'ik ben later'],
      ['zeg tegen de kring dat ik later ben', 'ik later ben'],
      ['send a message to the circle: running late', 'running late'],
      ['tell the circle I am late', 'I am late'],
    ]) {
      expect(plusLineOutcome(line, { circles }), line).toMatchObject({ kind: 'circle', atOnce: false, circleId: null, message: { text }, to: [{ circleId: 'c1', name: 'Thuis' }, { circleId: 'c2', name: 'Werk' }] });
    }
    // one circle: still a card
    expect(plusLineOutcome('tell the circle I am late', { circles: circles.slice(0, 1) })).toMatchObject({ atOnce: false, message: { text: 'I am late' } });
  });

  it('no circle, or no words to send: not a message', () => {
    expect(plusLineOutcome('tell the circle I am late', { circles: [] })?.message).toBeUndefined();
    expect(plusLineOutcome('stuur een bericht naar de kring', { circles })?.message).toBeUndefined();
  });

  it('the card says the message, the circle on its button, and its yes passes the line on', () => {
    const t = (k, v) => `${k}${v ? JSON.stringify(v) : ''}`;
    const card = { line: 'tell the circle I am late', ...plusLineOutcome('tell the circle I am late', { circles }) };
    const w = plusCardWords(card, { t });
    expect(w.question).toContain('circle.vandaag.plus_message_ask');
    expect(w.question).toContain('I am late');
    expect(w.labelFor({ circleId: 'c2', name: 'Werk' })).toContain('plus_circle_in');
    expect(plusCardCommands(card)).toEqual([{ appOrigin: 'messages', opId: 'passLine', args: { text: 'I am late' } }]);
  });
});

describe('sendCircleLine: the one send of a circle line', () => {
  it('appends the line as the person, shared with the circle, and fans the SIGNED statement of that same entry', async () => {
    const appended = [];
    const eventLog = { append: (e) => appended.push(e) };
    const rawCallSkill = vi.fn(async () => ({ ok: true, sent: 1 }));
    const signStatement = vi.fn(() => ({ body: { subject: 'x' } }));
    const marks = [];
    const deliveryStateMap = { set: (id, s) => marks.push([id, s]) };
    const { msgId } = sendCircleLine({ eventLog, rawCallSkill, deliveryStateMap, signStatement, circleId: 'c2', text: 'I am late' });
    expect(appended).toHaveLength(1);
    expect(JSON.stringify(appended[0])).toContain('I am late');
    expect(JSON.stringify(appended[0])).toContain(msgId);
    await vi.waitFor(() => expect(rawCallSkill).toHaveBeenCalled());
    expect(signStatement).toHaveBeenCalledWith('c2', msgId);
    expect(rawCallSkill.mock.calls[0].slice(0, 2)).toEqual(['pinboard', 'broadcastCircleChatStatement']);
    expect(rawCallSkill.mock.calls[0][2]).toMatchObject({ groupId: 'c2', msgId });
  });

  it('a composer\'s typed line and the "+" make the same entry: its two steps are the send\'s own two steps', () => {
    const entries = [];
    const eventLog = { append: (e) => entries.push(e) };
    const noFan = { rawCallSkill: null, deliveryStateMap: { set() {} } };
    sendCircleLine({ eventLog, ...noFan, circleId: 'c2', text: 'I am late', now: 5 });
    const { msgId, ts } = appendCircleLine({ eventLog, circleId: 'c2', text: 'I am late', now: 5 });
    fanCircleLine({ ...noFan, circleId: 'c2', msgId, text: 'I am late', ts });
    const shape = (e) => ({ ...e, id: 'x', payload: { ...e.payload, msgId: 'x' } });
    expect(entries).toHaveLength(2);
    expect(shape(entries[1])).toEqual(shape(entries[0]));
  });

  it('both composers (web and phone) append their typed line and fan it through circleLine, never inline', () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const web = readFileSync(join(here, '../../web/v2/circleApp.js'), 'utf8');
    const phone = readFileSync(join(here, '../../../basis-mobile/src/screens/v2/CircleLauncherScreen.js'), 'utf8');
    for (const [name, src] of [['web', web], ['phone', phone]]) {
      expect(src, name).toMatch(/import \{[^}]*appendCircleLine[^}]*fanCircleLine[^}]*\} from '[^']*circleLine\.js'/);
      // the fan-out is the circle line's fan (one call site per shell: the helper the retry and the bot use too)
      expect(src.match(/broadcastCircleFanOut\(/g) ?? [], name).toHaveLength(0);
      // a typed line of the person's, shared with the circle, is appended by appendCircleLine only
      expect(src, name).not.toMatch(/circleChatMessageEvent\(\{[^}]*actor: (LOCAL_ACTOR|'me')[^}]*text: line, scope: 'circle'/);
      expect(src, name).not.toMatch(/appendCircleMessage\(\{\s*actor: 'me',[^}]*scope: 'circle'/);
    }
  });
});
