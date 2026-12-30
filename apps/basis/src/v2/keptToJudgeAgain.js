/**
 * REFUSED FOR NOW. A statement of a retired address can arrive before the one that proves it (a later version that builds
 * on it, the last line the address signed). Its rail keeps it, in memory, and judges it again when a statement lands.
 * Never stored until it binds, so nothing reads it before; gone with a restart, when the lane's catch-up brings it
 * again. Bounded per circle: the oldest kept goes first.
 *
 * Wraps `rail.ingest`. The rail's binding verifier says which refusal is of this kind (`awaiting`).
 *
 * @param {object} a
 * @param {{ingest: Function}} a.rail
 * @param {number} a.max   how many are kept per circle
 * @param {(landed: object, here: Map<string, any>) => string[]} [a.next]  which kept hashes a landed statement can have
 *   proven; absent → every kept one
 */
export function keepToJudgeAgain({ rail, max, next = (_landed, here) => [...here.keys()] }) {
  const judging = new Set();      // `${circleId}|${hash}` being ingested now: a re-read's refusal keeps nothing
  const awaitingNow = new Set();  // …of those, what the verifier just reported
  const kept = new Map();         // circleId → Map(hash → the arguments it was handed in with)
  const baseIngest = rail.ingest.bind(rail);

  async function judge(circleId, args) {
    const key = `${circleId}|${args[0]?.body?.hash}`;
    judging.add(key); awaitingNow.delete(key);
    try { return { r: await baseIngest(circleId, ...args), awaits: awaitingNow.has(key) }; }
    finally { judging.delete(key); awaitingNow.delete(key); }
  }

  rail.ingest = async (circleId, ...args) => {
    const hash = args[0]?.body?.hash;
    const { r, awaits } = await judge(circleId, args);
    if (!r?.ok) {
      if (awaits && typeof hash === 'string') {
        const here = kept.get(circleId) ?? new Map();
        here.set(hash, args);
        while (here.size > max) here.delete(here.keys().next().value);
        kept.set(circleId, here);
      }
      return r;
    }
    const here = kept.get(circleId);
    here?.delete(hash);
    const landed = r.existed ? [] : [args[0]];
    while (landed.length && here?.size) {
      for (const h of next(landed.shift(), here)) {
        const again = here.get(h);
        if (!again) continue;
        const { r: now } = await judge(circleId, again);
        if (now?.ok) { here.delete(h); landed.push(again[0]); }
      }
    }
    return r;
  };

  return {
    /** From the binding verifier: this one is refused only for want of what proves it. */
    awaiting: (circleId, hash) => { const key = `${circleId}|${hash}`; if (judging.has(key)) awaitingNow.add(key); },
    kept: (circleId) => [...(kept.get(circleId)?.keys() ?? [])],
  };
}
