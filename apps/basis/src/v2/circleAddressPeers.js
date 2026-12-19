/**
 * THE PEER GRAPH KNOWS WHICH OF ITS ADDRESSES ARE A CIRCLE'S. Every send puts the address it reached in the graph, and
 * Contacten lists the graph: a member's per-circle address there was kept off the list only while this device could still
 * say whose it is. A leave, a removal, or a restart after the member moved to another address took that answer away, and
 * each such address became a nameless contact (2026-12-19: 24 of them, 44 after leaving a circle of 20).
 *
 * So the record itself says it (`circleAddressOf`, the circle), from the same roster reads the send gate asks
 * (`createCircleAddressIndex`): when the router writes the record, or, for an address reached before the roster showed
 * it, at the roster read that does. `listContacts` skips such a record for good; leaving the circle removes it.
 *
 * Only addresses are judged here. A person who wrote or was added stands in the graph under their own key, unmarked.
 */

/** @param {object|null} record  a peer graph record */
export const isCircleAddressRecord = (record) => typeof record?.circleAddressOf === 'string' && record.circleAddressOf !== '';

/** What the mark says for an address two of my circles claim: a circle's address, of no one circle. */
const SEVERAL = 'several';

/**
 * @param {object} a
 * @param {() => ({get: Function, upsert: Function, all: Function, remove: Function}|null)} a.graph  the shell's peer graph, handed late
 * @param {(address: string) => ({circleId: string}|{ambiguous: true}|null)} a.lookup  the send gate's index
 */
export function createCircleAddressPeers({ graph, lookup }) {
  const unplaced = new Set();   // written to the graph before any roster named them: asked again at the next roster read
  const left = new Set();       // of a circle left since this start: a send still under way does not bring them back
  const markOf = (address) => { const hit = lookup(address); return hit ? (hit.circleId ?? SEVERAL) : null; };

  return {
    /** The router's write: the record with its mark; nothing for an address of a circle that was left. */
    async upsert(record) {
      const address = record?.pubKey;
      const mark = typeof address === 'string' ? markOf(address) : null;
      if (!mark && left.has(address)) return null;
      if (!mark && typeof address === 'string') unplaced.add(address);
      return (await graph()?.upsert?.(mark ? { ...record, circleAddressOf: mark } : record)) ?? null;
    },

    /** A circle's roster was read: what it names is that circle's from here, also when the circle was left before. */
    async rosterRead() {
      for (const a of left) if (markOf(a)) left.delete(a);
      for (const a of [...unplaced]) {
        const mark = markOf(a);
        if (!mark) continue;
        unplaced.delete(a);
        if (await graph()?.get?.(a)) await graph().upsert({ pubKey: a, circleAddressOf: mark });
      }
    },

    /**
     * The circle was left: its addresses leave the graph, the marked ones and those its last roster named.
     * @param {string} circleId
     * @param {Iterable<string>} addresses
     */
    async circleLeft(circleId, addresses = []) {
      const gone = new Set(addresses);
      for (const a of gone) { left.add(a); unplaced.delete(a); }
      const g = graph();
      if (typeof g?.all !== 'function' || typeof g.remove !== 'function') return 0;
      const records = (await g.all()).filter((r) => r?.pubKey && (gone.has(r.pubKey) || r.circleAddressOf === circleId));
      for (const r of records) { left.add(r.pubKey); await g.remove(r.pubKey); }
      return records.length;
    },
  };
}
