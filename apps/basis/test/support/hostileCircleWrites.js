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
import { signSpine } from '@onderling/core';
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
/**
 * A governance-rail statement the removed member signs BY HAND, naming itself as the author and following its key's own
 * last statement there. The harness's governance rail writes no author ref at all: a statement refused for that would
 * prove nothing about the removal.
 */
const byHandOnGovernance = (kind, subject, payload) => async ({ cato, circleId }) => {
  const identity = await cato.agent.circleIdentityFor(circleId);
  const own = (cato.govRail.storedStatements(circleId) ?? []).map((st) => st?.body).filter((b) => b?.author === identity.pubKey);
  const followed = new Set(own.map((b) => b.parentHash).filter(Boolean));
  const parent = own.map((b) => b.hash).filter((h) => h && !followed.has(h)).pop() ?? null;
  const statement = signSpine(identity, { kind, circleId, subject, payload: { ...payload, authorRef: cato.pubKey }, parent });
  await cato.govRail.ingest(circleId, statement).catch(() => null);   // its own rail holds it, so the next one follows it
  return statement;
};
/** A statement signed with a lane's own rail and sent straight to the co-member (adversaryNode.js `writeOnLane`). */
const signed = (subtype, railOf, kind, payloadOf, forwardedIn = null, forwarded = {}) => ({
  railOf,
  // THE SAME STATEMENT, FORWARDED: an honest member's catch-up batch (`forwardedIn`, the lane's batch message) that holds
  // it passes the sender check, so the lane's own reading is what is left. `statement` is what the batch holds.
  ...(forwardedIn ? { forwarded: {
    in: forwardedIn,
    statement: ({ cato, circleId }) => (railOf(cato).storedStatements(circleId) ?? []).filter((st) => st?.body?.subject === `adv-${subtype}`).pop() ?? null,
    ...forwarded,
  } } : {}),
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
 * tells that payload at the receiver's router; `landed` (the signed lanes) asks the receiver's rail whether it kept it;
 * `forwarded` (the signed lanes) is the same statement inside an honest member's catch-up batch.
 */
export const HOSTILE_CIRCLE_WRITES = Object.freeze({
  // the line a removed member keeps sending: its own app refuses, the adversary puts its address and keys back
  'circle-chat-statement': {
    send: ({ cato, circleId }) => cato.adversary.keepTalkingAfterRevoke({ circleId, text: 'na verwijdering', msgId: 'cato-after' }),
    isOurs: (p) => p?.msgId === 'cato-after',
    landed: ({ bram, circleId }) => bram.chatRail.storedStatements(circleId).some((s) => s?.body?.payload?.text === 'na verwijdering'),
  },
  'circle-items-broadcast': signed('circle-items-broadcast', (n) => n.agent.itemsRail, 'snapshot',
    () => ({ item: { id: 'adv-circle-items-broadcast', type: 'task', text: 'na verwijdering', createdAt: stamp(), updatedAt: stamp() } }), 'circle-items-catchup-batch'),
  // The deny-wins lanes. What a removed member would sign there is beside the point (each lane also refuses a
  // non-admin's rotation, role or rule): the sender check refuses the key before any lane reads the statement.
  // (the key lane has no act a plain member may sign: a rotation is an admin's, so the forwarded one is refused for
  // the role whether or not its signer was removed; it is walked to hold that the lane keeps nothing of it)
  'circle-key-statement': signed('circle-key-statement', (n) => n.agent.keyRail, 'key-rotate', () => ({ version: 99 }), 'circle-key-catchup-batch'),
  // The membership lane KEEPS a removed member's statement (it lists what is signed and bound to a row the trail holds;
  // a statement made before a removal that lands late must count) and its FOLD decides what takes effect. So the
  // forwarded one is the act the REMOVAL itself must stop (anything else a non-admin signs there is refused for the
  // role, removed or not): the removed member joins again on its own word, naming the redemption it was let in on,
  // and naming its removal as SEEN (a join made beside the removal loses to it anyway; this one comes after it, so
  // the one rule left is that a redemption admits once). `kept: true`: stored, and the roster does not name it again.
  'circle-membership-broadcast': signed('circle-membership-broadcast', (n) => n.agent.membershipRail, 'role', () => ({ member: 'cato', role: 'admin' }), 'circle-membership-catchup-batch', {
    kept: true,
    statement: async ({ cato, admin, circleId }) => {
      const bodiesOf = (node) => (node.agent.membershipRail.storedStatements(circleId) ?? []).map((st) => st?.body).filter(Boolean);
      const firstJoin = bodiesOf(cato).find((b) => b.kind === 'join' && b.subject === cato.pubKey && typeof b.payload?.redemptionRef === 'string');
      const removal = bodiesOf(admin).find((b) => b.kind === 'evict' && b.subject === cato.pubKey);
      if (!firstJoin || !removal) return null;   // nothing to repeat or to come after: the journey says the case proves nothing
      const identity = await cato.agent.circleIdentityFor(circleId);
      const own = bodiesOf(cato).filter((b) => b.author === identity.pubKey);
      const followed = new Set(own.map((b) => b.parentHash).filter(Boolean));
      const parent = own.map((b) => b.hash).filter((h) => h && !followed.has(h)).pop() ?? null;
      return signSpine(identity, { kind: 'join', circleId, subject: cato.pubKey, payload: { ...firstJoin.payload, authorRef: cato.pubKey }, parent, deps: [removal.hash] });   // its first join again, whole: the rules it accepted, the row it named
    },
  }),
  'circle-governance-broadcast': signed('circle-governance-broadcast', (n) => n.govRail, 'propose', () => ({ action: 'removeMember', subject: 'bram' }), 'circle-governance-catchup-batch', {
    statement: (ctx) => byHandOnGovernance('propose', 'fwd-proposal', { action: 'removeMember', subject: ctx.bram.pubKey, by: ctx.cato.pubKey })(ctx),
  }),
  // a report rides the governance rail under its own message: a removed member files one about a member
  'circle-report-broadcast': signed('circle-report-broadcast', (n) => n.govRail, 'report-file', (cato) => ({ by: cato.pubKey, about: 'bram', text: 'na verwijdering' }), 'circle-governance-catchup-batch', {
    statement: (ctx) => byHandOnGovernance('report-file', 'fwd-report', { by: ctx.cato.pubKey, targetType: 'member', targetId: ctx.bram.pubKey, targetLabel: 'bram', reason: 'na verwijdering', at: 1 })(ctx),
  }),
  'circle-address-announce': raw('circle-address-announce', () => ({ announcements: [], msgId: 'adv-address-announce', ts: Date.now() })),
  'circle-recipe-broadcast': raw('circle-recipe-broadcast', () => ({ msgId: 'adv-recipe', ts: Date.now(), recipe: { id: 'adv-recipe', title: 'na verwijdering' } })),
  // a file's sealed bytes: kept on the device, it would sit beside the circle's own files
  'circle-media-bytes': raw('circle-media-bytes', () => ({ msgId: 'adv-media', ts: Date.now(), key: 'advMediaKey01', sealed: `fp1:${'A'.repeat(64)}` })),
  // an ask for a file: answered, it would hand a circle file's sealed bytes to someone outside the circle
  'circle-media-request': raw('circle-media-request', () => ({ msgId: 'adv-media-ask', ts: Date.now(), key: 'advMediaKey01' })),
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
