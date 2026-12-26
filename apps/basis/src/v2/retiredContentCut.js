/**
 * WHERE A RETIRED ADDRESS STOPPED ON THE CONTENT LANES (chat, items, rules and votes). A re-key's retirement names the
 * address's last membership statement (`upTo`), and that statement names, signed, the address's own last statements on
 * the other lanes (`payload.laneHeads`, circleEntryRail). So a line is provably from before the move when it is one of
 * those, or comes before one along the address's own chain: the same on every device, whatever arrived first. A member
 * who was away hears the retirement first and the line after it, from someone else.
 */
import { MEMBERSHIP_LANE } from './membershipManifest.js';
import { GOVERNANCE_LANE } from './governanceManifest.js';
import { ITEMS_LANE } from './itemsManifest.js';
import { CHAT_LANE } from './chatManifest.js';

export const CONTENT_LANES = Object.freeze([CHAT_LANE, ITEMS_LANE, GOVERNANCE_LANE]);

/** The signed bodies one lane holds for a circle. A chat entry is the bubble itself, its statement beside the text. */
export function laneBodies(eventLog, lane, circleId) {
  try {
    const entries = typeof eventLog?.entriesOf === 'function'
      ? eventLog.entriesOf(lane, circleId)
      : eventLog.query({}).filter((e) => (e?.circleId ?? e?.payload?.circleId) === circleId);
    return entries.filter((e) => e?.type === lane).map((e) => e.payload?.body ?? e.payload?.statement?.body).filter(Boolean);
  } catch { return []; }
}

/** An author's statements that no later one of theirs follows: one, or one per device that signed at the same address. */
export function authorTips(bodies, author) {
  const mine = bodies.filter((b) => b.author === author && typeof b.hash === 'string');
  const followed = new Set(mine.map((b) => b.parentHash).filter(Boolean));
  return [...new Set(mine.map((b) => b.hash).filter((h) => !followed.has(h)))];
}

/**
 * @param {{query: Function, entriesOf?: Function, version?: number}} eventLog  the device log
 * @returns {(circleId: string, author: string, upTo: string, hash: string) => boolean}  whether `author` signed `hash`
 *   on a content lane before it stopped at `upTo`; false when what is held here does not show it (yet)
 */
export function contentCutOn(eventLog) {
  let at = null;
  let covered = new Map();   // `${circleId}|${author}|${upTo}` → the hashes from before the cut, as the log stands now
  return (circleId, author, upTo, hash) => {
    const version = typeof eventLog?.version === 'number' ? eventLog.version : null;
    if (version === null || version !== at) { covered = new Map(); at = version; }
    const key = `${circleId}|${author}|${upTo}`;
    let before = covered.get(key);
    if (!before) {
      before = new Set();
      const last = laneBodies(eventLog, MEMBERSHIP_LANE, circleId).find((b) => b.hash === upTo && b.author === author);
      const heads = (Array.isArray(last?.payload?.laneHeads) ? last.payload.laneHeads : []).filter((h) => typeof h === 'string' && h);
      if (heads.length) {
        const own = new Map();
        for (const lane of CONTENT_LANES) for (const b of laneBodies(eventLog, lane, circleId)) if (b.author === author) own.set(b.hash, b);
        for (const head of heads) {
          // the head itself needs no holding; from there back as far as this device holds the chain
          for (let h = head; h && !before.has(h); h = own.get(h)?.parentHash ?? null) before.add(h);
        }
      }
      covered.set(key, before);
    }
    return before.has(hash);
  };
}
