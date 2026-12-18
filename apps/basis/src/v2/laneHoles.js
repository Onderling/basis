/**
 * laneHoles — what this device LACKS in the middle of a lane it holds.
 *
 * A catch-up names the newest statements a device holds, and the member who answers takes everything before them as
 * held. A statement missed in the middle (its copy refused or dropped, the next one landed) is then never sent again. So
 * the ask also names the holes: the statements a held one points back to (its writer's previous one, and the heads its
 * writer had seen) that are not held here.
 *
 * NOT EVERY MISSING PREDECESSOR IS A HOLE. The items lane lets go of statements after their time, and a person can clear
 * a conversation: the oldest statement still held then points back to one that is gone on purpose, and asking for it would
 * bring it back at every connect. So a predecessor counts only when something OLDER by the same writer as the statement
 * that names it is still held: what is older than a hole is let go of before it. "Older" is: it arrived here before, and
 * it does not itself follow from that statement (a hole filled late arrives after what it precedes).
 *
 * LIMIT: a first statement missed with nothing older of that writer held is not seen as a hole. A hole nobody can
 * fill (a line edited since: only its newest statement is kept) is named at every connect, up to the cap, newest first.
 */
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';

/** The most holes one ask names, and the most an answer reads. */
export const LACKS_MAX = param({ key: 'replay.lacksMax', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 20 });

const parentsOf = (b) => [b?.parentHash, ...(Array.isArray(b?.deps) ? b.deps : [])].filter((h) => typeof h === 'string' && h);

/**
 * @param {object[]} arrived  the lane's statement bodies in one circle, oldest ARRIVAL first
 * @param {number} [max]
 * @returns {string[]} the hashes lacked, those named by the newest arrivals first
 */
export function holesIn(arrived, max = Number(LACKS_MAX)) {
  const bodies = (Array.isArray(arrived) ? arrived : []).filter((b) => typeof b?.hash === 'string' && b.hash);
  const held = new Set(bodies.map((b) => b.hash));
  if (bodies.every((b) => parentsOf(b).every((h) => held.has(h)))) return [];   // the ordinary case: nothing lacked
  const place = new Map(bodies.map((b, i) => [b.hash, i]));
  const byWriter = new Map();
  const followers = new Map();
  for (const b of bodies) {
    (byWriter.get(b.author) ?? byWriter.set(b.author, []).get(b.author)).push(b);
    for (const p of parentsOf(b)) (followers.get(p) ?? followers.set(p, []).get(p)).push(b.hash);
  }
  const followsFrom = (hash) => {
    const seen = new Set([hash]);
    const queue = [hash];
    while (queue.length) for (const f of followers.get(queue.pop()) ?? []) if (!seen.has(f)) { seen.add(f); queue.push(f); }
    return seen;
  };
  const holes = new Set();
  for (let i = bodies.length - 1; i >= 0 && holes.size < max; i -= 1) {
    const b = bodies[i];
    const missing = parentsOf(b).filter((h) => !held.has(h) && !holes.has(h));
    if (!missing.length) continue;
    const before = (byWriter.get(b.author) ?? []).filter((x) => place.get(x.hash) < i);
    if (!before.length) continue;
    const after = followsFrom(b.hash);
    if (before.some((x) => !after.has(x.hash))) for (const h of missing) if (holes.size < max) holes.add(h);
  }
  return [...holes];
}

/** The holes an ask names, as the answering side reads them: strings only, never more than the cap. */
export const lacksOf = (payload) => new Set((Array.isArray(payload?.lacks) ? payload.lacks.slice(0, Number(LACKS_MAX)) : []).filter((h) => typeof h === 'string' && h));
