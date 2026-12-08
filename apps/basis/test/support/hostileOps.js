/**
 * WHAT A MEMBER WITHOUT THE AUTHORITY SIGNS, one entry per statement that needs more than membership.
 *
 * A lane manifest says who each of its statements is accepted from (`acceptedFrom` on the op row, `ACCEPTED_FROM` in
 * `@onderling/app-manifest`). A statement any member may sign is covered by the removed member's walk
 * (removedMemberRefusedEverywhere.relay.test.js). Every other one is here: `hostile` is what a real member who lacks
 * that authority sends for it, and `allowed` is the same act by someone who holds it. The journey
 * (test/v2/memberWithoutAuthorityRefused.relay.test.js) walks this list and nothing else: after `hostile` an honest
 * device shows what it showed before, after `allowed` it does not. The second half is what makes the first worth
 * something: a statement refused for its shape would pass the first half for the wrong reason. `changes` names the part
 * of what a device shows (the journey's `shows`: roster, rules, settings, keys, reports, proposals, note) that the
 * allowed act changes, so the second half holds for that part and not for any change anywhere.
 *
 * `allowed: null` with a `why`: nobody can do it a second time in one circle (its creation), or it takes a proof the
 * walk's members cannot be given twice. The fitness test (everyOpThatActsOnOthersHasAHostileJourney.test.js) is red
 * for a manifest op that needs an entry and has none, and for an entry whose op is gone.
 *
 * In `ctx`: `C` the circle, `admin` its founder, `member` an honest member (the victim), `mal` the adversary (a member,
 * never an admin), `to` the honest members' circle addresses, `refOf(node)` a node's ref in the circle.
 */
import { signSpine, deriveCircleAddress, signCircleLinkFromSeed } from '@onderling/core';
import { normalizeCirclePolicy } from '../../src/v2/circlePolicy.js';
import { chainPlaceOn } from './adversaryNode.js';

export const LANE_SUBTYPE = Object.freeze({
  membership: 'circle-membership-broadcast',
  governance: 'circle-governance-broadcast',
  reports: 'circle-report-broadcast',   // a report rides the governance rail under its own message: only admins and the reporter hold it
  keys: 'circle-key-statement',
  'items-lane': 'circle-items-broadcast',
});

const railOf = (node, lane) => ({ membership: node.agent.membershipRail, governance: node.govRail, reports: node.govRail, keys: node.agent.keyRail, 'items-lane': node.agent.itemsRail })[lane];

/**
 * The adversary signs `kind` as itself, about `subject`: its own key, its own ref. Signed by hand, not with a rail of
 * the harness (whose governance rail writes no ref at all: a statement refused for that would prove nothing here).
 */
const asItself = (lane, kind, subject, payload) => (ctx) => asAnother(lane, kind, subject, payload, ctx.refOf(ctx.mal))(ctx);
/** The adversary signs `kind` under its own key, naming `as` as the author. */
const asAnother = (lane, kind, subject, payload, as) => ({ mal, C, to }) => mal.adversary.signAs({
  circleId: C, rail: railOf(mal, lane), subtype: LANE_SUBTYPE[lane], kind, subject, payload, as, to,
});
/**
 * `node` signs `kind` as itself, the same way, takes it on its own lane and sends it to every other member, as the
 * lane's fan does.
 */
export const signedBy = (node, lane, kind, subject, payload) => async ({ C, all, refOf }) => {
  const rail = railOf(node, lane);
  let statement = null;
  if (lane === 'items-lane') {
    // the agent's own items rail writes its own ref, and takes what it signs
    statement = (await rail.append(C, { kind, subject, payload }))?.statement ?? null;
    if (!statement) throw new Error(`items: ${kind} was not signed by the one who may`);
  } else {
    const identity = await node.agent.circleIdentityFor(C);
    // on its key's own line there (it takes each one it signs, so the rail holds the last)
    statement = signSpine(identity, { kind, circleId: C, subject, payload: { ...(payload ?? {}), authorRef: refOf(node) }, ...chainPlaceOn(rail, C, identity.pubKey) });
    await rail.ingest(C, statement);
  }
  for (const other of all.filter((n) => n !== node)) {
    await node.agent.sendPeerMessage(other.agent.circleAddressFor(C), { subtype: LANE_SUBTYPE[lane], circleId: C, event: statement, msgId: `ok-${statement.body.hash.slice(0, 12)}`, ts: Date.now() }, { circleId: C });
  }
  return statement;
};

/**
 * An address statement's payload as a re-key signs it, for an address minted here: the address of a fresh seed, and
 * the link proof by the key behind that address, naming `memberRef` as the member it belongs to.
 */
const freshAddressFor = (C, memberRef, fill) => {
  const seed = new Uint8Array(32).fill(fill);
  const address = deriveCircleAddress(seed, C);
  return { address, proof: signCircleLinkFromSeed(seed, C, C, address, memberRef), primary: true };
};

export const NOTE_ID = 'note-of-the-member';
export const OWN_NOTE_ID = 'note-of-the-adversary';
const now = () => new Date().toISOString();
const noteAs = (body, id = NOTE_ID) => ({ id, type: 'note', body, createdAt: now(), updatedAt: now() });
/**
 * THE CONTROL for the items entries: the adversary signs a note of its OWN by hand, the same way and in the same shape
 * as its rewrite of a co-member's note. It must land on an honest device: then the hand-signed path is one the lane
 * takes, and what refuses the rewrite is whose note it is.
 */
export const ownNoteByHand = (ctx) => asItself('items-lane', 'snapshot', OWN_NOTE_ID, { item: noteAs('its own words', OWN_NOTE_ID) })(ctx);

export const REPORT_ID = 'report-by-the-member';
/** A settings proposal the member opens in the walk's setup (a member may propose one; it waits for an admin's yes). */
export const PROPOSAL_ID = 'proposal-by-the-member';
/** The newest key event this node holds for the circle (the circle is sealed in the walk's setup). */
function newestKeyEvent(node, C) {
  const events = (node.agent.keyRail.storedStatements(C) ?? []).map((st) => st?.body?.payload?.event).filter((e) => Number.isFinite(Number(e?.version)));
  if (!events.length) throw new Error('no key event held: seal the circle first');
  return events.sort((a, b) => Number(b.version) - Number(a.version))[0];
}
const nextKey = (node, C) => { const e = newestKeyEvent(node, C); return { event: { ...e, version: Number(e.version) + 1 } }; };
/**
 * The circle's settings as `node` holds them, with one switch turned (the calendar tab): a change that is a settings
 * change and nothing else. Who decides a removal or a role change stays as it was, so the steps after this one are
 * still judged by the rule the circle was made with.
 */
/** The newest statements a rail holds (those no other statement there follows): a content lane's tips. */
const tipsOf = (rail, C) => {
  const held = (rail?.storedStatements?.(C) ?? []).map((st) => st?.body).filter(Boolean);
  const named = new Set(held.flatMap((b) => [b.parentHash, ...(b.deps ?? [])]).filter(Boolean));
  return held.map((b) => b.hash).filter((h) => h && !named.has(h));
};
/**
 * A settings statement's payload as the settings lane signs it (policyUpdateLane.js): the policy, its version, and the
 * content lanes' tips as the signer's device holds them. Without the tips a statement could be refused for its shape.
 */
const settingsPayload = async (node, C) => ({ policy: await oneSwitchTurned(node, C), version: 2, contentUpTo: { items: tipsOf(node.agent.itemsRail, C), chat: tipsOf(node.chatRail, C) } });
const oneSwitchTurned = async (node, C) => {
  const now = normalizeCirclePolicy((await node.settings.policies.get(C)) ?? {});
  return normalizeCirclePolicy({ ...now, features: { ...now.features, calendar: !now.features.calendar } });
};

export const HOSTILE_OPS = Object.freeze([
  // ── the membership lane ───────────────────────────────────────────────────────────────────────────────────────────
  // Before `membership.role`: its allowed half makes the member a second admin, and with two admins a rules change
  // needs a vote, so the admin's bare rules-update after it is skipped (by design) and its half would prove nothing.
  {
    op: 'governance.rulesUpdate', lane: 'governance', what: 'replaces the circle\'s rules',
    hostile: (ctx) => [asItself('governance', 'rules-update', 'rules-v2', { rules: { text: 'a member\'s rules' }, version: 2 })(ctx)],
    allowed: (ctx) => signedBy(ctx.admin, 'governance', 'rules-update', 'rules-v2', { rules: { text: 'the admin\'s rules' }, version: 2 })(ctx),
    changes: 'rules',   // the field of what an honest device shows that this act changes
  },
  {
    op: 'membership.role', lane: 'membership', what: 'makes itself an admin',
    hostile: (ctx) => [asItself('membership', 'role', ctx.refOf(ctx.mal), { role: 'admin' })(ctx)],
    allowed: (ctx) => signedBy(ctx.admin, 'membership', 'role', ctx.refOf(ctx.member), { role: 'admin' })(ctx),
    changes: 'roster',   // the field of what an honest device shows that this act changes
  },
  {
    op: 'membership.join', lane: 'membership', what: 'admits someone on its own word',
    hostile: (ctx) => [asItself('membership', 'join', ctx.outsider, { peerDisplay: 'let in by a member' })(ctx)],
    allowed: (ctx) => signedBy(ctx.admin, 'membership', 'join', ctx.outsider, { peerDisplay: 'let in by the admin' })(ctx),
    changes: 'roster',   // the field of what an honest device shows that this act changes
  },
  {
    op: 'membership.create', lane: 'membership', what: 'founds the circle a second time, with itself as founder',
    hostile: (ctx) => [asItself('membership', 'create', ctx.refOf(ctx.mal), {})(ctx)],
    allowed: null, why: 'a circle is made once: the founder being its admin is the act that was allowed',
  },
  {
    op: 'membership.rulesAccept', lane: 'membership', what: 'accepts the rules for a co-member',
    hostile: (ctx) => [
      asItself('membership', 'rules-accept', ctx.refOf(ctx.member), { rulesAccepted: '41' })(ctx),
      asAnother('membership', 'rules-accept', ctx.refOf(ctx.member), { rulesAccepted: '42' }, ctx.refOf(ctx.member))(ctx),
    ],
    allowed: (ctx) => signedBy(ctx.member, 'membership', 'rules-accept', ctx.refOf(ctx.member), { rulesAccepted: '43' })(ctx),
    changes: 'roster',   // the field of what an honest device shows that this act changes
  },
  {
    op: 'membership.props', lane: 'membership', what: 'renames a co-member',
    hostile: (ctx) => [
      asItself('membership', 'member-props', ctx.refOf(ctx.member), { displayName: 'Renamed by a member' })(ctx),
      asAnother('membership', 'member-props', ctx.refOf(ctx.member), { displayName: 'Renamed in her name' }, ctx.refOf(ctx.member))(ctx),
    ],
    allowed: (ctx) => signedBy(ctx.member, 'membership', 'member-props', ctx.refOf(ctx.member), { displayName: 'Her own new name' })(ctx),
    changes: 'roster',   // the field of what an honest device shows that this act changes
  },
  {
    // an address the adversary minted, with a link proof that NAMES THE CO-MEMBER: the proof verifies for her row, so
    // what refuses it is that the roster reads an address statement only from the row's own author
    // (`addressStatementsOf`). The same statement by the member, about a fresh address of her own, lands.
    op: 'membership.address', lane: 'membership', what: 'states an address it minted as a co-member\'s primary',
    hostile: (ctx) => [
      asItself('membership', 'address', ctx.refOf(ctx.member), freshAddressFor(ctx.C, ctx.refOf(ctx.member), 9))(ctx),
      asAnother('membership', 'address', ctx.refOf(ctx.member), freshAddressFor(ctx.C, ctx.refOf(ctx.member), 9), ctx.refOf(ctx.member))(ctx),
    ],
    allowed: (ctx) => signedBy(ctx.member, 'membership', 'address', ctx.refOf(ctx.member), freshAddressFor(ctx.C, ctx.refOf(ctx.member), 11))(ctx),
    changes: 'roster',   // the field of what an honest device shows that this act changes
  },
  {
    op: 'membership.addressRevoke', lane: 'membership', what: 'retires a co-member\'s address',
    hostile: (ctx) => [
      asItself('membership', 'address-revoke', ctx.member.agent.circleAddressFor(ctx.C), { upTo: 'f'.repeat(64) })(ctx),
      asAnother('membership', 'address-revoke', ctx.member.agent.circleAddressFor(ctx.C), { upTo: 'f'.repeat(64) }, ctx.refOf(ctx.member))(ctx),
    ],
    allowed: null, why: 'a retirement takes the person\'s recovery phrase reveal, which this walk\'s member spends nowhere',
  },
  {
    op: 'membership.personKey', lane: 'membership', what: 'announces a new person key for a co-member',
    hostile: (ctx) => [
      asItself('membership', 'person-key', ctx.refOf(ctx.member), { version: 2, pubKey: ctx.mal.pubKey })(ctx),
      asAnother('membership', 'person-key', ctx.refOf(ctx.member), { version: 2, pubKey: ctx.mal.pubKey }, ctx.refOf(ctx.member))(ctx),
    ],
    allowed: null, why: 'a new person key takes the person\'s recovery phrase reveal, which this walk\'s member spends nowhere',
  },
  // ── the governance lane ───────────────────────────────────────────────────────────────────────────────────────────
  {
    op: 'governance.policyUpdate', lane: 'governance', what: 'changes the circle\'s settings',
    hostile: (ctx) => [settingsPayload(ctx.mal, ctx.C).then((payload) => asItself('governance', 'policy-update', 'policy-v2', payload)(ctx))],
    allowed: async ({ admin, C }) => { await admin.settings.policies.update(C, await oneSwitchTurned(admin, C)); return admin.settings.lane.state(C); },
    changes: 'settings',   // the field of what an honest device shows that this act changes
  },
  {
    // a close of someone else's open proposal: it would freeze the vote on every device (L1425's read). Not the
    // proposer, not an admin: as itself, and naming the proposer
    op: 'governance.resolve', lane: 'governance', what: 'closes a co-member\'s open proposal',
    hostile: (ctx) => [
      asItself('governance', 'resolve', PROPOSAL_ID, { status: 'rejected', by: ctx.refOf(ctx.mal), at: 2 })(ctx),
      asAnother('governance', 'resolve', PROPOSAL_ID, { status: 'rejected', by: ctx.refOf(ctx.member), at: 2 }, ctx.refOf(ctx.member))(ctx),
    ],
    // the proposer withdraws it
    allowed: (ctx) => signedBy(ctx.member, 'governance', 'resolve', PROPOSAL_ID, { status: 'rejected', by: ctx.refOf(ctx.member), at: 3 })(ctx),
    changes: 'proposals',   // the field of what an honest device shows that this act changes
  },
  {
    op: 'governance.reportResolve', lane: 'governance', what: 'closes a report it is not an admin for',
    hostile: (ctx) => [asItself('reports', 'report-resolve', REPORT_ID, { outcome: 'dismissed', at: 1 })(ctx)],
    allowed: (ctx) => signedBy(ctx.admin, 'reports', 'report-resolve', REPORT_ID, { outcome: 'dismissed', at: 1 })(ctx),
    changes: 'reports',   // the field of what an honest device shows that this act changes
  },
  // ── the items lane ────────────────────────────────────────────────────────────────────────────────────────────────
  {
    op: 'items.snapshot', lane: 'items-lane', what: 'rewrites a co-member\'s note',
    hostile: (ctx) => [asItself('items-lane', 'snapshot', NOTE_ID, { item: noteAs('rewritten by a member') })(ctx)],
    allowed: (ctx) => signedBy(ctx.member, 'items-lane', 'snapshot', NOTE_ID, { item: noteAs('rewritten by its maker') })(ctx),
    changes: 'note',   // the field of what an honest device shows that this act changes
  },
  {
    op: 'items.remove', lane: 'items-lane', what: 'removes a co-member\'s note',
    hostile: (ctx) => [asItself('items-lane', 'remove', NOTE_ID, { id: NOTE_ID })(ctx)],
    allowed: (ctx) => signedBy(ctx.admin, 'items-lane', 'remove', NOTE_ID, { id: NOTE_ID })(ctx),
    changes: 'note',   // the field of what an honest device shows that this act changes
  },
  // ── the acts that end a membership, last: the allowed half takes a member out ────────────────────────────────────
  {
    op: 'membership.leave', lane: 'membership', what: 'leaves for a co-member',
    hostile: (ctx) => [
      asItself('membership', 'leave', ctx.refOf(ctx.member), {})(ctx),
      asAnother('membership', 'leave', ctx.refOf(ctx.member), {}, ctx.refOf(ctx.member))(ctx),
    ],
    allowed: (ctx) => signedBy(ctx.member, 'membership', 'leave', ctx.refOf(ctx.member), {})(ctx),
    changes: 'roster',   // the field of what an honest device shows that this act changes
  },
  {
    op: 'membership.evict', lane: 'membership', what: 'removes a co-member',
    hostile: (ctx) => [asItself('membership', 'evict', ctx.refOf(ctx.member), {})(ctx)],
    allowed: (ctx) => signedBy(ctx.admin, 'membership', 'evict', ctx.refOf(ctx.mal), {})(ctx),
    changes: 'roster',   // the field of what an honest device shows that this act changes
  },
  // ── the key lane, after everything else: the allowed half gives the circle a new key ─────────────────────────────
  {
    op: 'keys.establish', lane: 'keys', what: 'gives the circle a first key of its own',
    hostile: (ctx) => [asItself('keys', 'key-establish', `${ctx.C}:first-key-by-a-member`, { event: { ...newestKeyEvent(ctx.mal, ctx.C), version: 1 } })(ctx)],
    allowed: null, why: 'a circle gets its first key once: the admin sealing it in the setup is the act that was allowed',
  },
  {
    op: 'keys.rotate', lane: 'keys', what: 'rotates the circle\'s key',
    hostile: (ctx) => [asItself('keys', 'key-rotate', `${ctx.C}:rotated-by-a-member`, nextKey(ctx.mal, ctx.C))(ctx)],
    allowed: (ctx) => signedBy(ctx.admin, 'keys', 'key-rotate', `${ctx.C}:rotated-by-the-admin`, nextKey(ctx.admin, ctx.C))(ctx),
    changes: 'keys',   // the field of what an honest device shows that this act changes
  },
]);
