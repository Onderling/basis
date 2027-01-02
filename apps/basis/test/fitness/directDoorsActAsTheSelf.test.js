/**
 * FITNESS — A DIRECT DOOR ACTS AS THE SELF THE MESSAGE WAS WRITTEN TO (the persona wall). The inbound door
 * (src/v2/inboundSelf.js) hands every message on with the self that owns the address it came to. A direct entry of the
 * shared inbound table (src/v2/inboundWiring.js) that writes through the device's waist without that self would act as
 * the general persona for a message written to another one. This fires every direct entry the table holds at a
 * persona's address and fails on any waist call it makes that is not made as that persona, and on a direct entry that
 * makes no such call only when it is declared below with its reason. A new direct entry is red until it is built per
 * self (`perSelf`) or declared.
 */
import { describe, it, expect } from 'vitest';
import { buildInboundWiring } from '../../src/v2/inboundWiring.js';
import { DIRECT_SUBTYPES } from '../../src/v2/directDoors.js';

const WERK = 'werk-persona-key';
const SELF = { id: 'p-werk', key: WERK };

/**
 * Direct entries whose waist calls are NOT the self's, with why. Each one still reads the address the message came to
 * where it needs a self (the contact door's `to`).
 */
const NOT_BY_SELF = Object.freeze({
  // the join handshake names a circle: it answers as that circle's self (`circleSelf`), which the circle decides
  'group-redeem-request': 'the circle the request names picks the self it answers as',
  'group-redeem-response': 'the joiner\'s own pending join, keyed by its nonce; it writes nothing itself',
});

const SOON = () => new Date(Date.now() + 86_400_000).toISOString();
/** One payload every direct handler can take far enough to act: the fields each reads. */
const payloadFor = (subtype) => ({
  subtype, type: 'p2p-chat', sentAt: Date.now(), msgId: `m-${subtype}`, messageId: `m-${subtype}`, ts: Date.now(),
  text: 'hoi', body: 'hoi', event: { id: 'ev-1', title: 'Eten', startsAt: SOON() }, eventId: 'ev-1', response: 'accepted', title: 'Eten',
  copy: { id: 'c1', type: 'note', title: 'x' },
});

describe('FITNESS — every direct door acts as the self the message was written to', () => {
  const calls = [];
  const callSkill = async (app, op, args, ctx) => { calls.push({ app, op, actAs: ctx?.actAs ?? null }); return { ok: true, id: 'ev-1', event: { id: 'ev-1', title: 'Eten', attendees: ['addr-cor'] }, items: [] }; };
  const agent = { selfOfAddress: async () => SELF, messageRequests: { isBlocked: () => false } };
  const { handlers } = buildInboundWiring({
    agent, callSkill, logger: { info() {}, warn() {}, error() {}, debug() {} },
    contactChannel: { subtypes: { in: 'contact-reply', out: 'contact-msg' }, replyHandler: (fn) => (f, p) => fn(p), messageHandler: (fn) => (f, p) => fn(p), knownSender: () => true },
    onContactReply: () => {}, pendingRedeems: new Map(), applyIncomingReceipt: () => {},
    calendar: { addMainBubble: () => {} }, deliverToContactThread: async () => ({}), sharedWithMeStore: { add: async () => ({}) },
    refusedAt: () => () => {},
  });
  const direct = DIRECT_SUBTYPES.filter((s) => typeof handlers[s] === 'function');

  it('reads a real table', () => { expect(direct.length, 'direct entries found').toBeGreaterThan(6); });

  for (const subtype of direct) {
    if (NOT_BY_SELF[subtype]) continue;
    it(`${subtype}: every waist call it makes is made as the persona it was written to`, async () => {
      calls.length = 0;
      await handlers[subtype]('addr-cor', payloadFor(subtype), { to: 'werk-address', selfAt: async () => SELF });
      const asSomeoneElse = calls.filter((c) => c.actAs !== WERK).map((c) => `${c.app}.${c.op}`);
      expect(asSomeoneElse, `${subtype} acted as the general persona for a message to Werk (build it with perSelf, or declare it)`).toEqual([]);
    });
  }

  it('a declared exception is still a direct entry of the table', () => {
    const stale = Object.keys(NOT_BY_SELF).filter((s) => typeof handlers[s] !== 'function' || !DIRECT_SUBTYPES.includes(s));
    expect(stale, 'declared but not a direct entry any more: drop the declaration').toEqual([]);
  });
});
