/**
 * A MOVE THAT A RE-KEY LEFT UNFINISHED. From its first introduction on, a re-key's old address may be retired at every
 * member before this device has moved (personaRekey.js). Closed in between, this device would speak from an address nobody
 * admits, with no phrase in hand. So the re-key keeps the next root first, in the device's sealed slot, and the start finishes
 * the move with it: every circle of the persona, held for sealing, before this device signs anything. What follows the move
 * (the hand-over, the rotation, the retirements) is what any cut-off re-key owes (owedRetirements.js).
 *
 * THE PERSON'S OWN ROW DECIDES. It moves when the next address stands on the row in a circle: then somebody may know it. Not
 * there: nobody was told, the old address stands, and the root stays kept. Retired there, or handed over to a later address,
 * in ANY circle: the person moved past it in another ceremony, and it is given up. That next root is handed to this device
 * by the one that made it.
 */
import { deriveCircleAddress } from '@onderling/core';

/**
 * @param {object} a
 * @param {Map<string, object>} a.personas   each persona's running identity (`circleRoot`, `nextRoot`, `switchCircleRoot`, `dropNextRoot`)
 * @param {(pid: string) => Promise<string[]>} a.circlesOf  the persona's circles
 * @param {(circleId: string) => string|null} a.circleAddressFor  the address this device presents there
 * @param {(circleId: string) => Promise<object|null>} a.ownRowOf  this self's own row
 * @param {(circleIds: string[]) => Promise<void>} a.keepWhatItOpens  what the address being left can open, kept
 * @param {Function} a.moveCircleRootHeld    the switch, with the circles held (circleRootHandOver.js)
 * @param {{installIn: Function, tell: Function}} a.rootMove  what follows a move (circleRootMove.js)
 * @param {{moved: Function}} a.speakAsHeard which of this device's addresses each member admits
 * @param {{running: Function, movedOtherwise: Function}} a.owed  what a cut-off re-key still owes (owedRetirements.js)
 */
export function createUnfinishedMove({ personas, circlesOf, circleAddressFor, ownRowOf, keepWhatItOpens, moveCircleRootHeld, rootMove, speakAsHeard, owed }) {
  const waiting = () => [...personas].filter(([pid, rt]) => rt?.nextRoot && !owed.running(pid));
  const finishOne = async (pid, rt) => {
    const next = rt.nextRoot;
    const stood = rt.circleRoot.epoch;
    const circles = await circlesOf(pid);
    let stands = false; let passed = false;
    for (const c of circles) {
      let row = null;
      try { row = await ownRowOf(c); } catch { row = null; }
      if (!row) continue;
      const address = deriveCircleAddress(next.seed, c);
      if ((row.retiredAddresses ?? []).some((r) => r?.address === address) || (row.movedAddresses ?? []).some((m) => m?.from === address)) passed = true;
      if ([row.circleAddress, ...(row.circleAddresses ?? [])].includes(address)) stands = true;
    }
    if (passed) { await rt.dropNextRoot(); await owed.movedOtherwise(pid, stood); return; }
    if (!stands) return;
    const left = circles.map((c) => [c, circleAddressFor(c)]);
    await keepWhatItOpens(circles);
    if ((await moveCircleRootHeld(pid, circles, () => rt.switchCircleRoot(next))) !== true) return;
    for (const [c, address] of left) if (address) speakAsHeard.moved(c, address);
    await rootMove.installIn(circles, { tag: 'ceremony', when: 'at the move a re-key left unfinished' });
    await rootMove.tell({ epoch: next.epoch, circleIds: circles });
    console.info(`[ceremony] finished the move a re-key left unfinished (epoch ${next.epoch}, ${circles.length} circle(s))`);
  };
  let last = Promise.resolve();
  return {
    /** A next root is kept that no running re-key will move to itself. */
    pending: () => waiting().length > 0,
    /** One run at a time; a move that fails is said and tried at the next call. Never throws. */
    finishMoves: () => {
      last = last.then(async () => {
        for (const [pid, rt] of waiting()) {
          try { await finishOne(pid, rt); }
          catch (err) { console.warn(`[ceremony] the move a re-key left unfinished waits: ${err?.message ?? err}`); }
        }
      });
      return last;
    },
  };
}
