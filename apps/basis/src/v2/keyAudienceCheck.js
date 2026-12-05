/**
 * THE KEY'S AUDIENCE FOLLOWS THE MEMBERSHIP (the audience check). Every change that adds someone to a sealed circle's
 * key asks the membership lane first; a REMOVAL that was lost (its rotation never written: a crash, a device offline, a
 * member another instance admitted and this one never knew) leaves its holder in the key file. This round finds such a
 * holder and takes it out. It runs on the KEY OWNER's device only (the producer that holds the circle's root), when the
 * producer starts and after each membership event the router handles.
 *
 * One round, revoke-only, fail-safe:
 *   - the controller key and this device's own key are always kept;
 *   - every other recipient is looked up in THIS device's grant notes (the producer's `keyHolders`: written only when
 *     this device's grant added that key, never re-attributed, removed by its revoke); a link proof does not bind a
 *     person, so an address on a roster row is not used to name a key's holder. A noted person whom the lane holds OUT
 *     (pinboard `memberStatus`) is revoked with a ban, AT MOST ONE per round (a revoke is a rotation), and the status is
 *     asked again inside the write (`stillOut`); in, cannot-place and unnoted ('unmapped', e.g. a holder another
 *     instance granted) are kept and counted;
 *   - if the read cannot answer, nothing is revoked this round, and the round says so;
 *   - a member who is IN and has moved past an old circle address (a re-key, a revoked device: the address is on
 *     their own row's `retiredAddresses`) has that old address's key banned here, by the owner: a member's device no
 *     longer writes the key file, so its own ban reaches the key this way. Only when THIS device's grant note holds that
 *     key for THAT SAME member, never by the row alone: a member's address revoke can put any address on its own row,
 *     and by the row alone it could rotate another member out. Never an address the row still lists as current. It is
 *     the round's one rotation when no out holder took it, and is asked again inside the write;
 *   - a recipient-sealed (p3) circle is skipped OUT LOUD, once per circle per start: its outside grantees have no record
 *     to tell them from a lost removal.
 * The round's line carries counts only (no keys, no names): found, kept, revoked, unmapped, cannot-place.
 * Holders another instance granted stay unmapped until the link proof binds the person (its own row).
 */
import { log as structuredLog } from '@onderling/logger';
import { processRefusalLog } from './refusalLog.js';
import { sealingPublicKeyFromNetworkKey } from '@onderling/pod-client';
import { memberStatusReader } from './circlePodProducer.js';

const skippedOutLoud = new Set();   // circles whose p3 skip was said this start

/**
 * @param {object} a
 * @param {string} a.circleId
 * @param {object} a.producer        the circle's producer (controlAgent, ownsRoot, controllerPublicKey, sealingIdentity, persist)
 * @param {string} a.storagePosture  'p2' is checked; 'p3' is skipped out loud; anything else is not sealed
 * @param {(circleId: string, webid: string) => Promise<'in'|'out'|null>} a.memberStatusOf  the lane's answer (pinboard memberStatus)
 * @param {(circleId: string) => Promise<object[]>} [a.rowsOf]  the circle's member rows (pinboard listGroupMembers): their
 *   `retiredAddresses`; absent → no retired address is looked at
 * @param {(address: string) => string} [a.keyOfAddress]  a circle address's sealing key
 * @param {{note: Function}} [a.refusals]
 * @param {{info: Function, warn: Function}} [a.log]
 * @returns {Promise<{checked: boolean, revoked: number, reason?: string, counts?: object}>}
 */
export async function checkKeyAudience({ circleId, producer, storagePosture, memberStatusOf, rowsOf = null, keyOfAddress = sealingPublicKeyFromNetworkKey, refusals = null, log = structuredLog } = {}) {
  const ca = producer?.controlAgent;
  if (!circleId || !ca || producer?.ownsRoot !== true) return { checked: false, revoked: 0, reason: 'not-the-key-owner' };
  // the key container is the owner's alone to write (L1371): a circle whose members were granted before that deny
  // existed gets it here, at the owner's first round of the session, not only at its next grant. Once per agent; a
  // refusal is said and the round goes on (the next round, or the next grant, tries again)
  try { await ca.keysOwnerOnly?.(); } catch { log?.warn?.('key', 'keys-owner-only-unset', { posture: storagePosture ?? null }); }
  if (storagePosture === 'p3') {
    if (!skippedOutLoud.has(circleId)) {
      skippedOutLoud.add(circleId);
      (refusals ?? processRefusalLog()).note({ tag: 'key', lane: 'key', check: 'audience', reason: 'audience-not-checked' });
    }
    return { checked: false, revoked: 0, reason: 'recipient-sealed' };
  }
  if (storagePosture !== 'p2') return { checked: false, revoked: 0, reason: 'not-group-key' };
  let cur = null;
  try { cur = await ca.keyStore?.read?.(); } catch { cur = null; }
  const recipients = Array.isArray(cur?.recipients) ? cur.recipients : [];
  if (!recipients.length) return { checked: false, revoked: 0, reason: 'no-key-file' };
  let own = null;
  try { own = (await producer.sealingIdentity?.publicKey?.()) ?? null; } catch { own = null; }
  const keep = new Set([producer.controllerPublicKey, own].filter(Boolean));
  const ask = recipients.filter((k) => !keep.has(k));
  const counts = { found: recipients.length, kept: recipients.length - ask.length, revoked: 0, retired: 0, unmapped: 0, cannotPlace: 0 };
  if (!ask.length) { log?.info?.('key', 'audience-round', counts); return { checked: true, revoked: 0, counts }; }
  // the person each key was granted for, by this device; a person asked once per round
  const notes = producer.keyHolders;
  const people = [...new Set(ask.map((k) => notes?.of?.(k)).filter(Boolean))];
  const status = new Map();
  try {
    for (const p of people) status.set(p, await memberStatusOf(circleId, p));
  } catch {
    log?.warn?.('key', 'audience-round-unread', { found: counts.found });
    return { checked: false, revoked: 0, reason: 'cannot-read' };
  }
  let toRevoke = null;
  for (const k of ask) {
    const person = notes?.of?.(k) ?? null;
    const st = person ? status.get(person) : null;
    if (!person) { counts.kept += 1; counts.unmapped += 1; continue; }
    if (st === 'out' && !toRevoke) { toRevoke = { key: k, person }; continue; }   // one rotation per round
    counts.kept += 1;
    if (st !== 'in' && st !== 'out') counts.cannotPlace += 1;
  }
  // no out holder this round: an old address of a member who is in, whose key this device granted to that member
  if (!toRevoke && typeof rowsOf === 'function') {
    const stale = await retiredKeyOf({ circleId, rowsOf, memberStatusOf, keyOfAddress, notes, ask, status });
    if (stale) { toRevoke = stale; counts.kept -= 1; }   // counted as kept above; the write below says what it became
  }
  if (toRevoke) {
    try {
      const r = await ca.revokeRecipient({
        publicKey: toRevoke.key, policy: 'ban',
        // asked again on every compute of the write: a holder re-admitted since the read is not rotated out; an old
        // address is still the same member's, still retired, and that member still in
        stillOut: toRevoke.retired
          ? async () => !!(await retiredKeyOf({ circleId, rowsOf, memberStatusOf, keyOfAddress, notes, ask: [toRevoke.key], status: new Map() }))
          : async () => (await memberStatusOf(circleId, toRevoke.person)) === 'out',
      });
      if (r?.rotated) { counts.revoked = 1; if (toRevoke.retired) counts.retired = 1; await notes?.forget?.(toRevoke.key); await producer.persist?.(); }
      else counts.kept += 1;
    } catch (err) {
      counts.kept += 1;
      log?.warn?.('key', 'audience-revoke-failed', { code: String(err?.code ?? 'error') });
    }
  }
  log?.info?.('key', 'audience-round', counts);
  return { checked: true, revoked: counts.revoked, counts };
}

/**
 * The first key among `ask` that is an old address of a member who is IN: on that member's own row as retired, not
 * listed there as current, and granted by this device to that same member (its grant note). Null when none, or when a
 * read cannot answer (nothing is banned on a guess).
 */
async function retiredKeyOf({ circleId, rowsOf, memberStatusOf, keyOfAddress, notes, ask, status }) {
  let rows;
  try { rows = await rowsOf(circleId); } catch { return null; }
  const asking = new Set(ask);
  for (const row of Array.isArray(rows) ? rows : []) {
    const person = row?.webid;
    if (!person || !Array.isArray(row.retiredAddresses) || !row.retiredAddresses.length) continue;
    const current = new Set([row.circleAddress, ...(row.circleAddresses ?? [])].filter(Boolean));
    for (const r of row.retiredAddresses) {
      const address = r?.address;
      if (typeof address !== 'string' || current.has(address)) continue;
      let key = null;
      try { key = keyOfAddress(address); } catch { key = null; }
      if (!key || !asking.has(key) || notes?.of?.(key) !== person) continue;
      if (!status.has(person)) {
        try { status.set(person, await memberStatusOf(circleId, person)); } catch { return null; }
      }
      if (status.get(person) !== 'in') continue;
      return { key, person, retired: true };
    }
  }
  return null;
}

/**
 * One round for a circle, as a shell composes it: its producer, its posture, the read over the waist. The seam both
 * shells call after a producer's roster seed and that the router calls after each membership event it handles.
 */
export function runKeyAudienceCheck({ circleId, producer, callSkill }) {
  const rowsOf = typeof callSkill === 'function'
    ? async (groupId) => (await callSkill('pinboard', 'listGroupMembers', { groupId }))?.members ?? []
    : null;
  return checkKeyAudience({ circleId, producer, storagePosture: producer?.storagePosture, memberStatusOf: memberStatusReader(callSkill), rowsOf })
    .catch(() => ({ checked: false, revoked: 0, reason: 'threw' }));
}
