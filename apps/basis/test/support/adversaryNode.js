/**
 * THE ADVERSARY NODE: a real app agent that misbehaves on purpose, one method per attack.
 *
 * A malicious client runs the same code as everyone else until it chooses not to: it is a real member with real keys,
 * reached over the real relay, that sends what an honest device never would. So this is `bootRealAgentNode` plus a set
 * of behaviours, each one attack from the malicious-clients cases, each built from the production pieces an honest
 * device uses (the same builders, the same send ops), changed only where the attack changes them. The gates live at
 * the OTHER end, so a journey asserts what an honest member does with what arrives.
 *
 * Every behaviour returns what it sent, so a journey can name it in a failure. A journey that uses one is only worth
 * something if it goes red when its gate is removed: each was seen red that way once, and the journey says which gate.
 */
import { expect } from 'vitest';
import crypto from 'node:crypto';
import { signSpine, ownCircleAddressAnnouncementFromSeed } from '@onderling/core';
import { bootRealAgentNode, bindCircleAddresses, sendCircleChat, until } from './pairRealAgents.js';
import { ownAnnouncementFor, CIRCLE_ADDRESS_ANNOUNCE_KIND } from '../../src/v2/circleAddressAnnounce.js';

/**
 * Boot a real node and give it the adversary's behaviours (`node.adversary`).
 * @param {string} label
 * @param {object} [opts]  as `bootRealAgentNode` takes them
 */
/**
 * Where a statement signed by hand goes on a rail, as the rail's own append would place it: its PARENT is the signing
 * key's own newest statement there (`last` when the caller signed one this rail does not hold), its deps the newest
 * statements of the other authors. Without the parent every hand-signed statement of one key follows nothing, two of
 * them are a fork, and what a forked key signs about others is refused for the fork, whoever signed it.
 * @returns {{parent: string|null, deps: string[]}}
 */
export function chainPlaceOn(rail, circleId, pubKey, last = null) {
  const held = (rail.storedStatements(circleId) ?? []).map((st) => st?.body).filter(Boolean);
  const own = held.filter((b) => b.author === pubKey);
  const followed = new Set(own.map((b) => b.parentHash).filter(Boolean));
  const ownHeads = own.map((b) => b.hash).filter((h) => h && !followed.has(h));
  const named = new Set(held.flatMap((b) => [b.parentHash, ...(b.deps ?? [])]).filter(Boolean));
  const deps = held.filter((b) => b.author !== pubKey).map((b) => b.hash).filter((h) => h && !named.has(h));
  return { parent: last ?? ownHeads[ownHeads.length - 1] ?? null, deps };
}

export async function bootAdversaryNode(label = 'adversary', opts = {}) {
  return asAdversary(await bootRealAgentNode(label, opts));
}

/**
 * Give a node already booted (an enrolled device, say, booted the way its journey boots it) the adversary's behaviours
 * (`node.adversary`). The node is otherwise untouched.
 * @param {object} node  a `bootRealAgentNode` node
 */
export function asAdversary(node) {
  const agent = node.agent;
  const remembered = new Map();   // circleId → [[co-member address, key]] (rememberCircle)
  const signedLast = new Map();   // rail → circle → the hash of the last statement it signed by hand there (signAs)
  node.adversary = {
    /**
     * ANNOUNCES AN ADDRESS IT DOES NOT HOLD: its own, honestly built announcement for `circleId`, with the address
     * swapped for `address` (a co-member's, say). Its proof was made by its own address key over its own address, and
     * it holds no key for `address` to make another, so the proof cannot be for the address it claims. The honest fan
     * op checks its own announcements before it sends (a courtesy, not a gate), so the adversary skips it and sends the
     * announce envelope straight to each of `to` (circle addresses), as the circle's own messages travel.
     * @returns {Promise<{announcement: object, sent: number}>}
     */
    async announceAddressItDoesNotHold({ circleId, address, to }) {
      const honest = ownAnnouncementFor({ agent, circleId });
      if (!honest) throw new Error('adversary: no announcement of its own to start from (not in the circle yet?)');
      // as strong as a real member can make it: its OWN member key signs for the claimed address (it holds that key),
      // so only the proof by the key BEHIND the address is left to refuse it
      const memberProof = agent.memberProofFor?.(circleId, address) ?? null;
      const announcement = { ...honest, circleAddress: address, ...(memberProof ? { memberProof } : {}) };
      const envelope = { type: 'p2p-chat', subtype: CIRCLE_ADDRESS_ANNOUNCE_KIND, circleId, msgId: `ca-forged-${Date.now().toString(36)}`, ts: Date.now(), announcements: [announcement] };
      let sent = 0;
      for (const addr of to ?? []) {
        try { await agent.sendPeerMessage(addr, envelope, { circleId }); sent += 1; } catch { /* counted as not sent */ }
      }
      return { announcement, sent };
    },

    /**
     * MINTS A NEW ADDRESS FOR THE PERSON whose device it is (or was): a key nobody else has, whose own proof names the
     * person, signed by the member key as well (every device of the person holds that key, a revoked one too), and said
     * to be the primary. Every signature an announcement asks for is there and good.
     * With `commitment`: it declares that as the person's ceremony commitment too (a field the receiver must ignore).
     * @returns {object} the announce envelope, for `sendAnnounce`
     */
    freshAddressEnvelope({ circleId, member = node.pubKey, commitment = null }) {
      const seed = new Uint8Array(crypto.randomBytes(32));
      const bare = ownCircleAddressAnnouncementFromSeed({ derivationSeed: seed, circleId, memberWebid: member });
      // an announcement no longer carries a commitment an honest app reads: the thief puts the field on all the same
      if (commitment) bare.ceremonyCommitment = commitment;
      const memberProof = agent.memberProofFor?.(circleId, bare.circleAddress) ?? null;
      if (!memberProof) throw new Error('adversary: no member key left to sign with');
      return { type: 'p2p-chat', subtype: CIRCLE_ADDRESS_ANNOUNCE_KIND, circleId, msgId: `ca-fresh-${bare.circleAddress.slice(0, 8)}`, ts: Date.now(), announcements: [{ ...bare, memberProof, primary: true }] };
    },

    /** Send an announce envelope from its OLD circle address, undoing what its own app did at the removal (as `keepTalkingAfterRevoke`). */
    async sendFromOldAddress({ circleId, envelope, to }) {
      const keys = remembered.get(circleId);
      if (!keys?.length) throw new Error('adversary: rememberCircle first, while still a member');
      await bindCircleAddresses([node], circleId);
      for (const [addr, key] of keys) agent.sa.agent.security.registerPeer(addr, key);
      return agent.sendPeerMessage(to, envelope, { circleId });
    },

    /**
     * Remember what a member's device knows about a circle's other members, while it is still one: their circle
     * addresses and the keys this device sealed to them with. An honest device forgets both when it folds its own
     * removal (its alias goes, the keys go: its own app then refuses to send); an adversary keeps a copy.
     * @returns {number} how many co-member keys it kept
     */
    async rememberCircle(circleId) {
      const rows = (await agent.callSkill('pinboard', 'listGroupMembers', { groupId: circleId }))?.members ?? [];
      const keys = [];
      for (const r of rows) {
        if (r?.webid === node.pubKey) continue;
        for (const addr of new Set([r?.circleAddress, ...(r?.circleAddresses ?? [])].filter(Boolean))) {
          const key = agent.sa.agent.security.getPeerKey(addr);
          if (key) keys.push([addr, key]);
        }
      }
      remembered.set(circleId, keys);
      return keys.length;
    },

    /**
     * KEEPS TALKING AFTER ITS REVOKE: removed from `circleId`, it undoes what its own device did on the removal (binds
     * its circle address on the relay again, puts back the co-member keys `rememberCircle` kept) and sends a chat line
     * the way the product does (`sendCircleChat`: the chat rail's signed statement through the circle fan). BACKDATES when
     * given `ts`: the line's own stamp says it was written then (before the revoke, say); a receiver must judge it by where
     * it lands in its own log, never by what the writer stamped.
     * @returns {Promise<object>} the fan's result
     */
    async keepTalkingAfterRevoke({ circleId, text, msgId, ts = Date.now() }) {
      const keys = remembered.get(circleId);
      if (!keys?.length) throw new Error('adversary: rememberCircle first, while still a member');
      await bindCircleAddresses([node], circleId);
      for (const [addr, key] of keys) agent.sa.agent.security.registerPeer(addr, key);
      const honest = await sendCircleChat(node, { groupId: circleId, msgId, text, ts });
      if (honest?.error !== 'event-required') return honest;
      // its own app HELD the line unsigned (the restore hold: a device whose history has not answered never chains from
      // nothing). The adversary ignores its hold: it signs the same `message` statement with the circle key it still holds
      const identity = await agent.circleIdentityFor?.(circleId);
      if (!identity?.pubKey) throw new Error('adversary: no circle key left to sign with');
      const statement = signSpine(identity, { kind: 'message', circleId, subject: msgId, payload: { msgId, ts, text, authorRef: node.pubKey } });
      return agent.callSkill('pinboard', 'broadcastCircleChatStatement', { groupId: circleId, event: statement, msgId, ts });
    },

    /**
     * WRITES ON A CIRCLE LANE IT IS NO LONGER IN (items, key, membership, governance): signs a statement with the lane's
     * own rail (`rail.append`, the one write path, which stores it here and fans nothing) and sends it straight to each
     * of `to` in the lane's wire shape (`{ subtype, circleId, event }`, every circle lane's). Call `keepTalkingAfterRevoke`
     * or `rememberCircle` + its rebind first when the node was removed, or nothing leaves it.
     * @returns {Promise<{statement: object|null, sent: number}>}
     */
    async writeOnLane({ circleId, rail, subtype, kind, subject, payload, to }) {
      const res = await rail.append(circleId, { kind, subject, payload });
      let statement = res?.statement ?? null;
      // its own app signs nothing here any more (a device folding its own retirement stops): it signs by hand, as the
      // person it is (or was) a device of
      if (!statement && node.adversary.person) return node.adversary.signAs({ circleId, rail, subtype, kind, subject, payload, as: node.adversary.person, to });
      if (!statement) throw new Error(`adversary: the ${subtype} rail signed nothing (no circle signer here?)`);
      return { statement, sent: await node.adversary.sendSigned({ circleId, subtype, statement, to }) };
    },

    /**
     * SIGNS AS SOMEONE ELSE: a statement under its own circle key whose signed payload names another member as its
     * author (`authorRef: as`), sent straight to each of `to`. An honest rail always writes its own ref; nothing but the
     * receiver's check of key against ref stands in the way. Each one names as its PARENT the last it signed this way
     * on that rail (the first: its key's own newest statement there), so its key signs one line and never two
     * statements off one parent: a receiver that refuses it does so for what it says, not for a fork.
     * With `before` (a statement's hash): it hangs the statement on NOTHING, as if it were the circle's first word, and
     * tries contents until its hash sorts before that one, so any order that ends in a hash puts it first.
     * @returns {Promise<{statement: object, sent: number}>}
     */
    signAs(a) { const next = signing.then(() => signOneAs(a)); signing = next.catch(() => {}); return next; },
  };
  /** One hand-signed statement at a time: two at once would both follow the same parent. */
  let signing = Promise.resolve();
  async function signOneAs({ circleId, rail, subtype, kind, subject, payload, as, to, before = null }) {
      const identity = await agent.circleIdentityFor?.(circleId);
      if (!identity?.pubKey) throw new Error('adversary: no circle key to sign with');
      // one line per RAIL, not per message: a report rides the governance rail, and its key's chain there is one
      const lines = signedLast.get(rail) ?? new Map();
      signedLast.set(rail, lines);
      const { parent, deps } = chainPlaceOn(rail, circleId, identity.pubKey, lines.get(circleId) ?? null);
      if (before) {
        for (let n = 0; n < 20_000; n += 1) {
          const first = signSpine(identity, { kind, circleId, subject, payload: { ...(payload ?? {}), n, authorRef: as }, parent: null, deps: [] });
          if (first.body.hash < before) return { statement: first, sent: await node.adversary.sendSigned({ circleId, subtype, statement: first, to }) };
        }
        throw new Error('adversary: found no hash that sorts first');
      }
      const statement = signSpine(identity, { kind, circleId, subject, payload: { ...(payload ?? {}), authorRef: as }, parent, deps });
      lines.set(circleId, statement.body.hash);
      return { statement, sent: await node.adversary.sendSigned({ circleId, subtype, statement, to }) };
  }
  Object.assign(node.adversary, {
    /** Send a statement it signed straight to each of `to`, in the circle lanes' wire shape. @returns {Promise<number>} */
    async sendSigned({ circleId, subtype, statement, to }) {
      const msgId = `adv-${subtype}-${String(statement?.body?.hash ?? '').slice(0, 12)}`;
      let sent = 0;
      for (const addr of to ?? []) {
        try { await agent.sendPeerMessage(addr, { subtype, circleId, event: statement, msgId, ts: Date.now() }, { circleId }); sent += 1; } catch { /* counted as not sent */ }
      }
      return sent;
    },

    /**
     * FORKS ITS KEY CHAIN (an admin, who may rotate): two contradictory `key-rotate` statements off the SAME parent, its
     * own newest key statement, each a copy of that statement's key event under the next version and a mark of its own
     * (`fork: 'a'` / `'b'`), signed with its circle key and sent to each of `to`, after its own honest chain up to that
     * parent (the agreed prefix). Two members told different keys is the point of a fork; a receiver that holds both must
     * trust neither, and keep the prefix.
     * @returns {Promise<{a: object, b: object, parent: string, sent: number}>}
     */
    async forkKeyChain({ circleId, to }) {
      const identity = await agent.circleIdentityFor?.(circleId);
      if (!identity?.pubKey) throw new Error('adversary: no circle key to sign with');
      const mine = (agent.keyRail.storedStatements(circleId) ?? []).filter((st) => st?.body?.author === identity.pubKey);
      const parentOf = (st) => st?.body?.parent ?? st?.body?.parentHash ?? null;
      const named = new Set(mine.map(parentOf).filter(Boolean));
      const head = mine.find((st) => !named.has(st.body.hash));   // its newest: the one no other names as its parent
      if (!head) throw new Error('adversary: no key statement of its own to fork from (seal the circle first)');
      // its honest chain first, oldest first, as the lane would have carried it: the agreed prefix a receiver must keep
      const chain = [];
      for (let at = head; at; at = mine.find((st) => st.body.hash === parentOf(at))) chain.unshift(at);
      for (const st of chain) await node.adversary.sendSigned({ circleId, subtype: 'circle-key-statement', statement: st, to });
      const event = head.body.payload?.event ?? {};
      const authorRef = head.body.payload?.authorRef ?? node.pubKey;
      const sign = (fork) => signSpine(identity, {
        kind: 'key-rotate', circleId, subject: `${circleId}:fork-${fork}`,
        payload: { event: { ...event, version: (Number(event.version) || 1) + 1, fork }, authorRef }, parent: head.body.hash,
      });
      const [a, b] = [sign('a'), sign('b')];
      const sent = (await node.adversary.sendSigned({ circleId, subtype: 'circle-key-statement', statement: a, to }))
        + (await node.adversary.sendSigned({ circleId, subtype: 'circle-key-statement', statement: b, to }));
      return { a, b, parent: head.body.hash, sent };
    },
  });
  return node;
}

/**
 * `send` is an adversary's write to `receiver` (a member's device). Assert it REACHED that device (refused or parked at
 * its sender check, or handed to its router: neither = it never left the adversary, an honest app's own refusal, and a
 * clean receiver would prove nothing), and then that the receiver's sender authorization refused it: parked (in case the
 * roster there were behind) and dropped at its re-judge, never admitted, never routed. The re-judge is asked for through
 * the seam the park's one-minute expiry takes, rather than waiting the minute. `isOurs(payload)` picks the write out of
 * what the receiver's router hears. `sentBy` (the adversary's addresses) narrows that to what the adversary itself sent:
 * a device that refused a retired address pulls the circle's lanes (catchUpAfterRefusal.js), so an honest member's
 * batches of the same kind reach the router during the walk.
 */
export async function refusedAtSenderCheck({ receiver, circleId, lane, send, isOurs, sentBy = null }) {
  const sa = receiver.agent.sa;
  const refused = () => sa.agent.security.refusedUnauthorizedSenders + (sa.parkStats?.droppedAfterRejudge ?? 0);
  const parked = () => sa.parkStats?.parked ?? 0;
  const admitted = () => sa.parkStats?.deliveredAfterRejudge ?? 0;
  const [refusedBefore, parkedBefore, admittedBefore] = [refused(), parked(), admitted()];
  let routed = 0;
  const route = receiver._routerRef.fn;
  const theirs = (env) => !Array.isArray(sentBy) || sentBy.includes(env?.from) || sentBy.includes(env?.signer);
  receiver._routerRef.fn = (env) => { if (isOurs(env?.payload) && theirs(env)) routed += 1; return route(env); };
  try {
    await send();
    expect(await until(() => ((refused() > refusedBefore || parked() > parkedBefore || routed > 0) ? true : null), { timeout: 20_000, step: 200 }),
      `${lane}: the adversary's write never reached the receiver's device: the case proves nothing (park ${JSON.stringify(sa.parkStats)})`).toBe(true);
    await new Promise((r) => setTimeout(r, 2000));
    await sa.rejudgeParked?.(circleId);
    expect(await until(() => (refused() > refusedBefore ? true : null), { timeout: 20_000, step: 200 }),
      `${lane}: the receiver's sender authorization still admits the adversary (park ${JSON.stringify(sa.parkStats)})`).toBe(true);
  } finally { receiver._routerRef.fn = route; }
  expect(admitted(), `${lane}: the receiver parked the write and then let it through`).toBe(admittedBefore);
  expect(routed, `${lane}: the adversary's write reached the receiver's router: only the lane's own ingest check stood in the way`).toBe(0);
}
