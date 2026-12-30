/**
 * THE KEY'S AUDIENCE FOLLOWS THE MEMBERSHIP (the audience check). Every change that adds someone to a sealed circle's
 * key asks the membership lane first; a REMOVAL that was lost (its rotation never written: a crash, a device offline, a
 * member another instance admitted and this one never knew) leaves its holder in the key file. This round finds such a
 * holder and takes it out. It runs on the KEY OWNER's device only (the producer that holds the circle's root), when the
 * producer starts and after each membership event the router handles.
 *
 * It also GRANTS what the announce door could not yet: a member's address that arrived before the person key that vouches
 * for it is kept on the row as waiting, and gets the key here, once that key folds.
 *
 * One round, fail-safe:
 *   - the controller key and this device's own key are always kept;
 *   - every other recipient is looked up in THIS device's grant notes (the producer's `keyHolders`: written only when
 *     this device's grant added that key, never re-attributed, removed by its revoke); a link proof does not bind a
 *     person, so an address on a roster row is not used to name a key's holder. A noted person whom the lane holds OUT
 *     (pinboard `memberStatus`) is revoked with a ban, all who are out together in ONE rotation, and the status is
 *     asked again inside the write (`stillOut`); in, cannot-place and unnoted ('unmapped', e.g. a holder another
 *     instance granted) are kept and counted. An un-noted key that is an address the current person key of a member who
 *     is in vouches for is noted for that member at the end of the round: an owner who restored on a new phone has no
 *     notes, and without them a removal could not name a member's other devices. An address already dropped or retired
 *     by then, or one without a word, has nothing that ties it to the person: it stays unmapped;
 *   - a key of the circle that the key lane holds at or above the file's version, and the file does not, came late (a
 *     member who was behind) or from another admin, who without a pod has a key file of their own. It is taken into the
 *     file. But when it reaches a key this device took out, or one noted for a person who is out, the round rotates
 *     once, above both: to the file's holders, less who is out, and less whom the late key does not reach unless this
 *     device's roster has them standing (another admin took them out; handed back, the two would rotate for ever). A brake
 *     besides: a few times per key taken out in a window, then not until the window is over. A device whose self is no
 *     admin any more rotates past nothing: its file follows the lane. A late key that reaches a removed person's device nobody noted here cannot be told from that of
 *     a holder another admin let in: it is taken;
 *   - if the read cannot answer, nothing is revoked this round, and the round says so;
 *   - a member who is IN and has moved past an old circle address (a re-key, a revoked device: the address is on
 *     their own row's `retiredAddresses`) has that old address's key banned here, by the owner: a member's device no
 *     longer writes the key file, so its own ban reaches the key this way. Only when THIS device's grant note holds that
 *     key for THAT SAME member, never by the row alone: a member's address revoke can put any address on its own row,
 *     and by the row alone it could rotate another member out. Never an address the row still lists as current. It is
 *     the round's rotation when no out holder took it (all of them in one), and is asked again inside the write;
 *   - an address the member's CURRENT person key no longer vouches for (`droppedAddresses`: every word for it is of an
 *     older key, which a lost device held too) has its key taken out, under the same conditions, once ANOTHER address of
 *     that member is vouched for. By a forward rotation, not a ban: a good second device that has not said its new word
 *     yet keeps what it could read and is granted again at that word, then with the versions it missed, as long as the
 *     member did not leave in between (the mark names their stay, and the version the device was taken out of). Its note
 *     stays, so that a retirement which lands later still bans it from the history. ALL of them go in one rotation, in every round that finds any: a lost device can
 *     have planted many, and no later round is promised;
 *   - granted: an address on a member's row that a word of their current person key vouches for (`vouchedAddresses`),
 *     the member IN, the key not one this device banned; all asked again inside the write. An address that came without a
 *     word is not the round's to grant;
 *   - AN ADDRESS ITS OWN PERSON LEFT is banned here before anything is granted, on every admin's device: a retire that was
 *     cut off leaves it on the row, vouched for, and a lost phone holds it. Two signed records say so together: the
 *     address handed over to a next one (`movedAddresses`, signed by the address itself), and that next one signed a
 *     rotation without it. The lost phone can sign a rotation without the NEW address, but the new one never handed over
 *     to an address the phone holds, so that one is ignored. A re-key whose next address went by the live announce only
 *     left no such record: nothing is banned by it, and until one comes its key is only not granted (`leftOutByOwnAddress`);
 *   - in a recipient-sealed (p3) circle only the granting half runs; the rest is skipped OUT LOUD, once per circle per
 *     start: its outside grantees have no record to tell them from a lost removal.
 * The round's line carries counts only (no keys, no names): found, kept, revoked, unmapped, cannot-place.
 * Holders another instance granted stay unmapped until the link proof binds the person (its own row).
 */
import { log as structuredLog } from '@onderling/logger';
import { processRefusalLog } from './refusalLog.js';
import { sealingPublicKeyFromNetworkKey } from '@onderling/pod-client';
import { memberStatusReader, memberStayReader } from './circlePodProducer.js';

const skippedOutLoud = new Set();   // circles whose p3 skip was said this start

/**
 * @param {object} a
 * @param {string} a.circleId
 * @param {object} a.producer        the circle's producer (controlAgent, ownsRoot, sealingIdentity, persist)
 * @param {string} a.storagePosture  'p2' is checked; 'p3' is skipped out loud; anything else is not sealed
 * @param {(circleId: string, webid: string) => Promise<'in'|'out'|null>} a.memberStatusOf  the lane's answer (pinboard memberStatus)
 * @param {(circleId: string) => Promise<object[]>} [a.rowsOf]  the circle's member rows (pinboard listGroupMembers): their
 *   `retiredAddresses`; absent → no retired address is looked at
 * @param {(circleId: string, webid: string) => Promise<{admission: (string|null)}|null>} [a.stayOf]  which stay a member is
 *   in; absent → a device that comes back gets the current version only
 * @param {(address: string) => string} [a.keyOfAddress]  a circle address's sealing key
 * @param {{note: Function}} [a.refusals]
 * @param {{info: Function, warn: Function}} [a.log]
 * @returns {Promise<{checked: boolean, revoked: number, reason?: string, counts?: object}>}
 */
export async function checkKeyAudience({ circleId, producer, storagePosture, memberStatusOf, rowsOf = null, stayOf = null, keyOfAddress = sealingPublicKeyFromNetworkKey, refusals = null, log = structuredLog, asked = false } = {}) {
  const ca = producer?.controlAgent;
  if (!circleId || !ca || producer?.ownsRoot !== true) return { checked: false, revoked: 0, reason: 'not-the-key-owner' };
  // the key container is the owner's alone to write (L1371): a circle whose members were granted before that deny
  // existed gets it here, at the owner's first round of the session, not only at its next grant. Once per agent; a
  // refusal is said and the round goes on (the next round, or the next grant, tries again)
  try { await ca.keysOwnerOnly?.(); } catch { log?.warn?.('key', 'keys-owner-only-unset', { posture: storagePosture ?? null }); }
  if (storagePosture === 'p3' || storagePosture === 'p2') await banLeftBehind({ circleId, producer, rowsOf, keyOfAddress, log });
  if (storagePosture === 'p3') {
    if (!skippedOutLoud.has(circleId)) {
      skippedOutLoud.add(circleId);
      (refusals ?? processRefusalLog()).note({ tag: 'key', lane: 'key', check: 'audience', reason: 'audience-not-checked' });
    }
    await grantVouched({ circleId, producer, rowsOf, memberStatusOf, stayOf, keyOfAddress, log });
    return { checked: false, revoked: 0, reason: 'recipient-sealed' };
  }
  if (storagePosture !== 'p2') return { checked: false, revoked: 0, reason: 'not-group-key' };
  // BEFORE THIS DEVICE ROTATES BY ITSELF it asks the lane once whether somebody rotated already, and judges the whole
  // round again after the wait: what it read before is old, and the rotation may not be needed any more
  const askFirst = async () => { if (asked) return false; try { return (await producer.keyLane?.askFirst?.()) === true; } catch { return false; } };
  const again = () => checkKeyAudience({ circleId, producer, storagePosture, memberStatusOf, rowsOf, stayOf, keyOfAddress, refusals, log, asked: true });
  const late = await settleLateKeys({ circleId, producer, rowsOf, memberStatusOf, keyOfAddress, log, askFirst });
  if (late.asked) return again();
  let cur = null;
  try { cur = await ca.keyStore?.read?.(); } catch { cur = null; }
  const recipients = Array.isArray(cur?.recipients) ? cur.recipients : [];
  if (!recipients.length) return { checked: false, revoked: 0, reason: 'no-key-file' };
  let own = null;
  try { own = (await producer.sealingIdentity?.publicKey?.()) ?? null; } catch { own = null; }
  const keep = new Set([own].filter(Boolean));
  const ask = recipients.filter((k) => !keep.has(k));
  // …and the keys that left the current version but are still in the history: a retired one among them is banned there
  const past = [...new Set((cur.history ?? []).flatMap((h) => h?.recipients ?? []))].filter((k) => !keep.has(k) && !ask.includes(k));
  const counts = { found: recipients.length, kept: recipients.length - ask.length, revoked: 0, retired: 0, dropped: 0, granted: 0, noted: 0, unmapped: 0, cannotPlace: 0, ...late };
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
  const out = { holders: [] };
  for (const k of ask) {
    const person = notes?.of?.(k) ?? null;
    const st = person ? status.get(person) : null;
    counts.kept += 1;
    if (!person) { counts.unmapped += 1; continue; }
    if (st === 'out') out.holders.push({ key: k, person });   // all of them go together: no later round is promised
    else if (st !== 'in') counts.cannotPlace += 1;
  }
  const oldKeys = (listed, among, known) => oldKeysOf({ circleId, rowsOf, memberStatusOf, keyOfAddress, notes, ask: among, status: known, listed });
  // asked again on every compute of the write: a holder re-admitted since the read is not rotated out; an old address is
  // still the same member's, still retired or dropped, and that member still in
  const stillOut = ({ listed, holders }) => async (keys) => {
    if (listed) return (await oldKeys(listed, keys, new Map())).map((h) => h.key);
    const now = new Map();
    for (const { person } of holders) if (!now.has(person)) now.set(person, await memberStatusOf(circleId, person));
    return holders.filter((h) => keys.includes(h.key) && now.get(h.person) === 'out').map((h) => h.key);
  };
  const takeOut = async (what) => {
    const droppedHere = what.listed === 'droppedAddresses';
    let taken = [];
    try {
      // marked before the write: a device taken out and not marked would come back without what it missed
      const stays = new Map();
      if (droppedHere && typeof stayOf === 'function') {
        for (const { person } of what.holders) if (!stays.has(person)) stays.set(person, await stayOf(circleId, person));
        // …with the version it is taken out of, read AFTER the stay: every version past it was then made in that stay. A
        // round on rows from a moment ago can mark a device that just came back, in the member's NEW stay; without the
        // version, a round beside it handed over what was sealed while the member was out. Not listed any more: another
        // round took it out, under its own mark.
        const f = await ca.keyStore.read();
        for (const { key, person } of what.holders) {
          const stay = stays.get(person);
          if (!stay || !f?.recipients?.includes(key)) continue;
          // A MARK OF THE SAME STAY STANDS, with its earlier version: the device was granted at the door meanwhile and has
          // not had what it missed yet. Only the grant that brings it those versions clears the mark (grantVouched).
          const was = notes?.droppedIn?.(key) ?? null;
          if (was?.person === person && was.admission === (stay.admission ?? null) && was.version <= f.version) continue;
          await notes?.markDropped?.(key, person, stay.admission, f.version);
        }
      }
      const r = await ca.revokeRecipients({ publicKeys: what.holders.map((h) => h.key), policy: droppedHere ? 'graceful' : 'ban', stillOut: stillOut(what) });
      taken = r?.taken ?? [];
      if (r?.rotated) counts.revoked += 1;
      counts.kept -= taken.filter((k) => ask.includes(k)).length;
      if (what.listed === 'retiredAddresses') counts.retired = taken.length;
      if (droppedHere) counts.dropped = taken.length;
      else for (const k of taken) await notes?.forget?.(k);
      await notes?.markTakenOut?.(taken);
      if (taken.length) await producer.persist?.();
    } catch (err) {
      log?.warn?.('key', 'audience-revoke-failed', { code: String(err?.code ?? 'error') });
    }
    // A mark of a device that was not taken here stays: rounds overlap (each membership event starts one), another may have
    // taken it out, and the mark is what brings it the versions it missed. One that was never out has missed none: its
    // next look gives nothing and clears the mark.
  };
  if (out.holders.length) { if (await askFirst()) return again(); await takeOut(out); }
  if (typeof rowsOf === 'function') {
    // no out holder this round: the old addresses of members who are in, whose keys this device granted to them
    const retired = out.holders.length ? [] : await oldKeys('retiredAddresses', [...ask, ...past], status);
    if (retired.length && await askFirst()) return again();
    if (retired.length) await takeOut({ listed: 'retiredAddresses', holders: retired });
    // …and ALL that a person key dropped, in this round, whatever else it did: a lost device can have planted many, and
    // nothing says another round will come
    const dropped = await oldKeys('droppedAddresses', ask, status);
    if (dropped.length && await askFirst()) return again();
    if (dropped.length) await takeOut({ listed: 'droppedAddresses', holders: dropped });
  }
  counts.granted = await grantVouched({ circleId, producer, rowsOf, memberStatusOf, stayOf, keyOfAddress, log, counts });
  log?.info?.('key', 'audience-round', counts);
  return { checked: true, revoked: counts.revoked, counts };
}

/** The addresses of a member's row that handed over to a next one, which then rotated the key without them. */
async function banLeftBehind({ circleId, producer, rowsOf, keyOfAddress, log }) {
  const notes = producer.keyHolders;
  if (typeof notes?.ban !== 'function' || typeof producer.keyLane?.rotations !== 'function' || typeof rowsOf !== 'function') return;
  try {
    const moves = ((await rowsOf(circleId)) ?? []).map((r) => r?.movedAddresses ?? []).filter((m) => m.length);
    if (!moves.length) return;
    const own = (await producer.sealingIdentity?.publicKey?.()) ?? null;
    const rotations = await producer.keyLane.rotations();
    for (const moved of moves) for (const from of new Set(moved.map((m) => m.from))) {
      let key = null;
      try { key = keyOfAddress(from); } catch { key = null; }
      if (!key || key === own || notes.isBanned?.(key)) continue;
      // whom it handed over to, and whom they did: each step signed by the address that was left
      const after = new Set([from]);
      for (const a of after) for (const m of moved) if (m.from === a) after.add(m.to);
      after.delete(from);
      if (rotations.some((r) => after.has(r.by) && !r.recipients.includes(key))) await notes.ban(key);
    }
  } catch (err) { log?.warn?.('key', 'audience-left-unread', { code: String(err?.code ?? 'error') }); }
}

/**
 * The keys the lane holds that the file does not (the round's first step): taken into the file, or rotated past when one
 * of them reaches somebody who is out. Nothing while the lane has not answered, and nothing when a read fails.
 * @returns {Promise<{ takenOver: number, rotatedPast: number, asked?: true }>}  asked: nothing done, the round starts again
 */
async function settleLateKeys({ circleId, producer, rowsOf, memberStatusOf, keyOfAddress, log, askFirst }) {
  const ca = producer.controlAgent; const notes = producer.keyHolders; const done = { takenOver: 0, rotatedPast: 0 };
  if (!producer.keyLane || typeof ca.lateKeys !== 'function' || typeof rowsOf !== 'function') return done;
  try {
    if ((await producer.keyLane.answered()) !== true) return done;
    const events = await producer.keyLane.events();
    const rows = await ca.lateKeys({ events });
    if (!rows.length) return done;
    // the keys of the members who are in, as the roster has them now: one taken out and let in again is no stranger
    const standing = new Set();
    for (const row of (await rowsOf(circleId)) ?? []) {
      const old = new Set([...(row?.droppedAddresses ?? []), ...(row?.retiredAddresses ?? []).map((r) => r?.address ?? r)]);
      for (const a of [row?.circleAddress, ...(row?.circleAddresses ?? []), ...(row?.vouchedAddresses ?? [])]) if (a && !old.has(a)) { try { standing.add(keyOfAddress(a)); } catch { /* no key */ } }
    }
    const own = (await producer.sealingIdentity?.publicKey?.()) ?? null;
    const isOut = async (key) => {
      if (key === own) return false;
      const person = notes?.of?.(key) ?? null;
      if (person && (await memberStatusOf(circleId, person)) === 'out') return true;
      return notes?.wasTakenOut?.(key) === true && !standing.has(key);
    };
    const out = new Set();
    for (const key of new Set(rows.flatMap((r) => r.recipients))) if (await isOut(key)) out.add(key);
    const admin = out.size ? await producer.mayEstablishNow() : true;
    if (admin !== true && admin !== false) return done;   // cannot tell: neither, this round
    if (out.size && admin) {
      if (!producer.rotatePast.may([...out])) { log?.warn?.('key', 'audience-rotate-past-braked', { out: out.size }); return done; }
      if (await askFirst()) return { ...done, asked: true };
      // whom each late key reaches, over all its wraps
      const reach = new Map();
      for (const r of rows) reach.set(r.keyId, new Set([...(reach.get(r.keyId) ?? []), ...r.recipients]));
      const stays = (k) => k === own || (!out.has(k) && (standing.has(k) || [...reach.values()].every((to) => to.has(k))));
      if (await ca.rotateAbove({ version: Math.max(...rows.map((r) => r.version)), stays })) { done.rotatedPast = 1; producer.rotatePast.did([...out]); }
    } else done.takenOver = await ca.takeLateKeys({ events });
    if (done.rotatedPast || done.takenOver) await producer.persist?.();
  } catch (err) { log?.warn?.('key', 'audience-late-keys-failed', { code: String(err?.code ?? 'error') }); }
  return done;
}

/**
 * AN ADDRESS THE PERSON JUST LEFT, SEEN BEFORE ANYTHING SAYS SO. A device was removed and the key rotated past its address,
 * signed by the address the person presents now; the hand-over and the retirement are still under way, so the row lists the
 * old one as theirs. Granting it would give a lost device the key back. So it is skipped, not banned: only a key that stood in
 * a version before and that a rotation by the row's CURRENT address left out (one that came later was never left out), and only
 * until a hand-over that names either address is on the row. From then on `banLeftBehind` and the retirement decide. A lost
 * device that is the current address could keep a good one waiting that long, never longer.
 * @returns {(row: object, address: string, key: string) => Promise<boolean>} the lane is read once per round, at the first ask
 */
function leftOutByOwnAddress(producer) {
  let lane = null;
  const read = async () => ({ rotations: (await producer.keyLane?.rotations?.()) ?? [], events: (await producer.keyLane?.events?.()) ?? [] });
  return async (row, address, key) => {
    const now = row?.circleAddress;
    if (!now || now === address) return false;
    if ((row.movedAddresses ?? []).some((m) => m.from === address || m.to === now)) return false;
    lane ??= read();
    const { rotations, events } = await lane;
    return rotations.some((r) => r.by === now && Number.isInteger(r.version) && !r.recipients.includes(key)
      && events.some((e) => e.version < r.version && e.recipients?.includes(key)));
  };
}

/**
 * The granting half: every address a member's current person key vouches for, whose key is not in the file yet, or whose
 * device this round took out before and has not given what it missed since (the announce door may have granted it first).
 * Such an address whose key IS in the file without a note gets its note here.
 * @returns {Promise<number>} how many keys were added
 */
async function grantVouched({ circleId, producer, rowsOf, memberStatusOf, stayOf, keyOfAddress, log, counts = null }) {
  const ca = producer.controlAgent; const notes = producer.keyHolders;
  if (typeof rowsOf !== 'function' || typeof ca.grantRecipient !== 'function') return 0;
  let added = 0;
  let own = null;
  const leftOut = leftOutByOwnAddress(producer);
  try { own = (await producer.sealingIdentity?.publicKey?.()) ?? null; } catch { return 0; }
  try {
    const holds = new Set((await ca.keyStore?.read?.())?.recipients ?? []);
    if (!holds.size) return 0;   // no key yet: its first version is not this round's to make
    const rows = (await rowsOf(circleId)) ?? [];
    // the row this device's own key stands on. The addresses there move by the person's own re-key, which wraps the key to
    // the new one and then bans the old: noted, the round would do that ban in its place. On no row: this device is
    // moving right now (its key is the new one, the roster still has the old), so nothing is noted this round.
    const ownRow = rows.find((r) => [r?.circleAddress, ...(r?.circleAddresses ?? []), ...(r?.vouchedAddresses ?? [])].some((a) => {
      try { return !!own && !!a && keyOfAddress(a) === own; } catch { return false; }
    })) ?? null;
    for (const row of rows) {
      for (const address of row?.vouchedAddresses ?? []) {
        let key = null;
        try { key = keyOfAddress(address); } catch { key = null; }
        const out = key ? notes?.droppedIn?.(key) ?? null : null;
        if (!key || notes?.isBanned?.(key)) continue;
        if (!holds.has(key) && await leftOut(row, address, key)) continue;
        if (holds.has(key) && !out) {
          // IN THE FILE, AND NOBODY NOTED WHOSE: this owner restored on a new phone, the notes stayed on the lost one. The
          // address and the member's current person key name each other here, so it is noted, the member being in NOW.
          // A note that is there is never changed (`note` keeps the first). Never on this device's OWN person's row.
          if (notes && ownRow && row !== ownRow && !notes.of?.(key) && (await memberStatusOf(circleId, row.webid)) === 'in'
            && await notes.note?.(key, row.webid) && counts) counts.noted += 1;
          continue;
        }
        // asked on every compute of the write: still vouched for, not banned meanwhile, the member still in
        const isMember = async () => {
          if (notes?.isBanned?.(key)) return false;
          const now = ((await rowsOf(circleId)) ?? []).find((r) => r?.webid === row.webid);
          if (!now?.vouchedAddresses?.includes(address)) return false;
          if (!holds.has(key) && await leftOutByOwnAddress(producer)(now, address, key)) return false;   // read anew: the rotation can land meanwhile
          const st = await memberStatusOf(circleId, row.webid);
          return st === 'in' ? true : st === 'out' ? false : null;
        };
        // …and, for a device taken out before: still this member's, in the same stay → the version it was taken out of
        const missed = out && out.person === row.webid && typeof stayOf === 'function'
          ? async () => { const stay = await stayOf(circleId, row.webid); return !!stay && stay.admission === out.admission ? out.version : null; }
          : null;
        try {
          const r = await ca.grantRecipient({ publicKey: key, isMember, missed });
          if (r?.granted || r?.missed) { added += 1; await notes?.note?.(key, row.webid); }
          if (out && !r?.dropped) await notes?.clearDropped?.(key);
        } catch (err) { log?.warn?.('key', 'audience-grant-failed', { code: String(err?.code ?? 'error') }); }
      }
    }
  } catch { log?.warn?.('key', 'audience-grant-unread', {}); }
  if (added) await producer.persist?.();
  return added;
}

/**
 * The keys among `ask` that are an old address of a member who is IN: on that member's own row as `listed` says
 * (retired, or dropped by their current person key while another address is vouched for), not listed there as current,
 * and granted by this device to that same member (its grant note). None when a read cannot answer (nothing is taken out
 * on a guess).
 * @returns {Promise<Array<{key: string, person: string}>>}
 */
async function oldKeysOf({ circleId, rowsOf, memberStatusOf, keyOfAddress, notes, ask, status, listed }) {
  let rows;
  try { rows = await rowsOf(circleId); } catch { return []; }
  const asking = new Set(ask); const found = [];
  for (const row of Array.isArray(rows) ? rows : []) {
    const person = row?.webid;
    if (!person || !Array.isArray(row[listed]) || !row[listed].length) continue;
    if (listed === 'droppedAddresses' && !row.vouchedAddresses?.length) continue;
    const current = new Set([row.circleAddress, ...(row.circleAddresses ?? [])].filter(Boolean));
    for (const r of row[listed]) {
      const address = typeof r === 'string' ? r : r?.address;
      if (typeof address !== 'string' || current.has(address)) continue;
      let key = null;
      try { key = keyOfAddress(address); } catch { key = null; }
      if (!key || !asking.has(key) || notes?.of?.(key) !== person) continue;
      if (!status.has(person)) {
        try { status.set(person, await memberStatusOf(circleId, person)); } catch { return []; }
      }
      if (status.get(person) !== 'in') continue;
      found.push({ key, person }); asking.delete(key);
    }
  }
  return found;
}

/**
 * One round for a circle, as a shell composes it: its producer, its posture, the read over the waist. The seam both
 * shells call after a producer's roster seed and that the router calls after each membership event it handles.
 */
export function runKeyAudienceCheck({ circleId, producer, callSkill }) {
  const rowsOf = typeof callSkill === 'function'
    ? async (groupId) => (await callSkill('pinboard', 'listGroupMembers', { groupId }))?.members ?? []
    : null;
  return checkKeyAudience({ circleId, producer, storagePosture: producer?.storagePosture, memberStatusOf: memberStatusReader(callSkill), rowsOf, stayOf: memberStayReader(callSkill) })
    .catch(() => ({ checked: false, revoked: 0, reason: 'threw' }));
}
