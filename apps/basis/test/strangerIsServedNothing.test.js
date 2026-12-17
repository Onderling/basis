/**
 * NOTHING IS HANDED TO A STRANGER WHO ASKS. Every row of the wire register that answers (`serves`) is put through a real
 * agent's router from an address that is no member, no own device and no contact, and nothing may go back: not the
 * answer, not anything else. A row a shell does not route counts too (a request nobody handles is a row nobody judged).
 * The rows are read from the register, so a new answering row is in this test the day it is written.
 *
 * Who IS served is held per value elsewhere: members by catchUpServesMembersOnly.relay.test.js, an invite code by
 * groupRedeem's tests, the own devices by each sync's own tests. This holds the other half for every row at once.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { WIRE, setWireShapeCheck, wireShapeProblem } from '../src/v2/wireRegister.js';
import { bootRealAgentNode, createCircle, teardown } from './support/pairRealAgents.js';

const STRANGER = 'stranger-addr-0000000000000000000000000000';
const answering = Object.entries(WIRE).filter(([, r]) => r.serves);

/** A payload with every required field of the row, filled in plainly; a circle request names the node's own circle. */
const payloadOf = (name, row, circleId) => {
  const fill = { string: 'x', number: 0, boolean: false, list: [], object: {} };
  const p = {};
  for (const [k, kind] of Object.entries(row.fields)) if (!kind.endsWith('?')) p[k] = fill[kind];
  p.subtype = name;
  if ('circleId' in row.fields) p.circleId = circleId;
  if ('groupId' in row.fields) p.groupId = circleId;
  if ('answerEmpty' in row.fields) p.answerEmpty = true;   // a member holding nothing would still answer: the strictest ask
  return p;
};

describe('a stranger who asks is handed nothing', () => {
  let node = null; let circleId = null;
  const sent = [];
  afterAll(async () => { setWireShapeCheck(null); await teardown(node); });

  it('the register names who each answering row serves, and there are such rows', () => {
    expect(answering.length).toBeGreaterThan(10);
  });

  it('every answering row, asked by a stranger, is handled and answered with nothing', async () => {
    node = await bootRealAgentNode('served-nothing', { itemsLane: true, contactChannel: true });
    circleId = (await createCircle(node, { name: 'Kring' })).groupId;
    expect(typeof circleId).toBe('string');
    // every send this agent makes passes the one wire call (realAgent `wireSend`): record them, shapes still checked
    setWireShapeCheck((payload) => {
      sent.push(payload);
      const problem = wireShapeProblem(payload);
      if (problem) throw new Error(problem);
    });
    const handled = node.handlerSubtypes;
    const unrouted = []; const answered = [];
    for (const [name, row] of answering) {
      if (!handled.includes(name)) { unrouted.push(name); continue; }
      sent.length = 0;
      await node._routerRef.fn({ from: STRANGER, payload: payloadOf(name, row, circleId) });
      await new Promise((go) => { setTimeout(go, 50); });
      // an invite code that is not one of mine is told so, and given nothing: no join, no address
      const given = sent.filter((p) => !(p?.subtype === 'group-redeem-response' && p.ok !== true && !p.joinStatement && !p.circleAddress));
      if (given.length) answered.push(`${name} → ${given.map((p) => p?.subtype ?? p?.type ?? Object.keys(p ?? {})[0]).join(', ')}`);
    }
    expect(unrouted, 'answering rows no handler takes').toEqual([]);
    expect(answered, 'answered a stranger').toEqual([]);
  }, 60_000);
});
