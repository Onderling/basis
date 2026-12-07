/**
 * EVERY WRITE A CIRCLE MEMBER MAY SEND HAS A HOSTILE SENDER WALKING IT. The wire register (src/v2/wireRegister.js)
 * names every kind of circle message; each one is listed here with what a REMOVED member still sends on it: a signed
 * statement, a batch of them, an address, a recipe, and also an ask or an offer (a catch-up request that is answered
 * is a read after the removal). The journey
 * (test/v2/removedMemberRefusedEverywhere.relay.test.js) walks this list and nothing else, so what is listed is what is
 * walked; the fitness test (test/fitness/everyCircleWriteHasAHostileJourney.test.js) is red when the register gains a
 * circle message that is not listed. A new lane cannot land without its hostile write.
 *
 * A new item TYPE adds no row: it rides the items lane, and that lane's write is walked. A new LANE or a new circle
 * message adds a register row, and with it an entry here.
 */
import { WIRE } from '../../src/v2/wireRegister.js';

/** Every circle message in the register: all of them are walked, none is left out by its name. */
export function circleWritesAMemberMaySend(wire = WIRE) {
  return Object.keys(wire).filter((name) => wire[name]?.home === 'circle');
}

/** What is out of step between the register and a list of hostile writes: the unwalked, and entries for no row. */
export function hostileWriteGaps(names, writes) {
  const listed = Object.keys(writes ?? {});
  return { unwalked: names.filter((n) => !listed.includes(n)), stale: listed.filter((n) => !names.includes(n)) };
}

const stamp = () => new Date().toISOString();
/** A statement signed with a lane's own rail and sent straight to the co-member (adversaryNode.js `writeOnLane`). */
const signed = (subtype, railOf, kind, payloadOf) => ({
  railOf,
  send: ({ cato, circleId, to }) => cato.adversary.writeOnLane({
    circleId, rail: railOf(cato), subtype, kind, subject: `adv-${subtype}`, payload: payloadOf(cato), to,
  }),
  isOurs: (p) => p?.subtype === subtype && p?.event?.body?.subject === `adv-${subtype}`,
  landed: ({ bram, circleId }) => (railOf(bram).storedStatements(circleId) ?? []).some((st) => st?.body?.subject === `adv-${subtype}`),
});
/** A payload in the message's wire shape, sent straight to the co-member with the removed member's own key. */
const raw = (subtype, bodyOf) => ({
  send: async ({ cato, circleId, to }) => {
    for (const addr of to) await cato.agent.sendPeerMessage(addr, { subtype, circleId, ...bodyOf(cato) }, { circleId });
  },
  isOurs: (p) => p?.subtype === subtype,
});
/** A catch-up answer nobody asked for: an empty, finished batch is enough, the sender check refuses the key. */
const batch = (subtype) => raw(subtype, () => ({ statements: [], done: true }));
/** A catch-up ask from a key that was removed: answered, it would hand the lane's statements to someone outside. The
 *  walk holds that it never reaches a handler (the sender check refuses the key), so nothing is sent back. */
const ask = (subtype) => raw(subtype, () => ({ frontier: [], answerEmpty: true }));
/** A catch-up offer ("I hold this much for you") from a key that was removed: taking it up would ask that key for more. */
const offer = (subtype) => raw(subtype, () => ({ count: 3, approxBytes: 900 }));

/**
 * The hostile write per circle message, keyed by its wire subtype. `send` leaves the removed member's device; `isOurs`
 * tells that payload at the receiver's router; `landed` (the signed lanes) asks the receiver's rail whether it kept it.
 */
export const HOSTILE_CIRCLE_WRITES = Object.freeze({
  // the line a removed member keeps sending: its own app refuses, the adversary puts its address and keys back
  'circle-chat-statement': {
    send: ({ cato, circleId }) => cato.adversary.keepTalkingAfterRevoke({ circleId, text: 'na verwijdering', msgId: 'cato-after' }),
    isOurs: (p) => p?.msgId === 'cato-after',
    landed: ({ bram, circleId }) => bram.chatRail.storedStatements(circleId).some((s) => s?.body?.payload?.text === 'na verwijdering'),
  },
  'circle-items-broadcast': signed('circle-items-broadcast', (n) => n.agent.itemsRail, 'snapshot',
    () => ({ item: { id: 'adv-circle-items-broadcast', type: 'task', text: 'na verwijdering', createdAt: stamp(), updatedAt: stamp() } })),
  // The deny-wins lanes. What a removed member would sign there is beside the point (each lane also refuses a
  // non-admin's rotation, role or rule): the sender check refuses the key before any lane reads the statement.
  'circle-key-statement': signed('circle-key-statement', (n) => n.agent.keyRail, 'key-rotate', () => ({ version: 99 })),
  'circle-membership-broadcast': signed('circle-membership-broadcast', (n) => n.agent.membershipRail, 'role', () => ({ member: 'cato', role: 'admin' })),
  'circle-governance-broadcast': signed('circle-governance-broadcast', (n) => n.govRail, 'propose', () => ({ action: 'removeMember', subject: 'bram' })),
  // a report rides the governance rail under its own message: a removed member files one about a member
  'circle-report-broadcast': signed('circle-report-broadcast', (n) => n.govRail, 'report-file', (cato) => ({ by: cato.pubKey, about: 'bram', text: 'na verwijdering' })),
  'circle-address-announce': raw('circle-address-announce', () => ({ announcements: [], msgId: 'adv-address-announce', ts: Date.now() })),
  'circle-recipe-broadcast': raw('circle-recipe-broadcast', () => ({ msgId: 'adv-recipe', ts: Date.now(), recipe: { id: 'adv-recipe', title: 'na verwijdering' } })),
  'circle-chat-catchup-batch': batch('circle-chat-catchup-batch'),
  'circle-items-catchup-batch': batch('circle-items-catchup-batch'),
  'circle-key-catchup-batch': batch('circle-key-catchup-batch'),
  'circle-membership-catchup-batch': batch('circle-membership-catchup-batch'),
  'circle-governance-catchup-batch': batch('circle-governance-catchup-batch'),
  'circle-chat-catchup-request': ask('circle-chat-catchup-request'),
  'circle-items-catchup-request': ask('circle-items-catchup-request'),
  'circle-key-catchup-request': ask('circle-key-catchup-request'),
  'circle-membership-catchup-request': ask('circle-membership-catchup-request'),
  'circle-governance-catchup-request': ask('circle-governance-catchup-request'),
  'circle-chat-catchup-offer': offer('circle-chat-catchup-offer'),
  'circle-items-catchup-offer': offer('circle-items-catchup-offer'),
});
