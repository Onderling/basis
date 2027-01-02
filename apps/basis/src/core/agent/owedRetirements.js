/**
 * WHAT A RE-KEY STILL OWES WHEN THE APP CLOSES IN IT. A re-key moves this device to its next address and retires the one it
 * left, by the root's reveal. The root is on the device only while the phrase is typed: a re-key cut off after the move
 * could never retire the old address, and the members went on admitting it, a lost phone's too. So what needs the root is
 * signed BEFORE the move and kept in the device's sealed vault until it is done:
 *   · per circle, the retirement of the address being left (`address-revoke`'s own reveal, no new kind);
 *   · the PROOFS of the hand-over of the next root to the person's other full devices: their address is retired with it, and
 *     without the root they would be refused, with nobody left who can make one. Never the root's seed itself: the kept
 *     record alone lets nobody speak as the person. After the move the seed is the running identity's own.
 * Tried at the next start, at every connect and when a member answers: the hand-over, the introduction and the rotation (heldRotations.js), then
 * each retirement. A retirement is kept until the person's own row shows it.
 *
 * A RETIREMENT PASSES A GATE, per circle: the members were told the address presented now (at the re-key, in a later try,
 * or on the lane), and the rotation is stored or waits to be signed. Retired before that, the person would have no address
 * in the circle that anyone admits, and no phrase in hand to mend it. The own row is no proof: it is this device's own note.
 *
 * ONLY FOR A MOVE THAT HAPPENED. Each entry names the epoch it was made for, and nothing is sent while the device stands
 * below it: it would retire the address the device still speaks from. Such entries stay only while the next root of that
 * very epoch is kept too, so that a start can still make the move (unfinishedMove.js). Otherwise they are dropped: their
 * cut (`upTo`) would refuse everything that address signed since.
 *
 * TWO MARKS ON AN ENTRY. `early`: its cut is the introduction itself and it may have gone out before the move, said by the
 * address being left. It carries the whole `statement`, signed by that address: a later start sends that very one, for the
 * first time or once more, and signs nothing. `ahead`: signed before its
 * introduction and never replaced (the app closed between the two), so its cut refuses the introduction on the lane; the
 * members have to be told live first.
 */
export const OWED_RETIREMENTS_KEY = 'rekey-owed';

/**
 * @param {object} a
 * @param {{ get: Function, set: Function }} a.vault   the device's sealed vault
 * @param {(pid: string) => number|null} a.epochOf     the epoch a persona's circle root stands at; null when it is not here
 * @param {(pid: string) => number|null} [a.nextEpochOf]  the epoch of the next root kept beside it, or null
 * @param {(circleId: string) => string|null} a.circleAddressFor  the address this device presents there
 * @param {(circleId: string) => Promise<boolean>} a.mayRetire  this device has caught up there, and the rotation is stored or queued
 * @param {(circleId: string, from: string) => Promise<boolean>} a.introduceAgain  says the present address from one left;
 *   true when a member was reached
 * @param {(circleId: string) => Promise<object|null>} a.ownRowOf  this self's own row
 * @param {(kept: {circleId: string, address: string, reveal: object, upTo: string|null, statement?: object}, o?: {asKept: boolean, withEnd?: boolean}) => Promise<boolean>} a.sayRetirement  (`withEnd`: what the old address signed up to its end goes first)
 * @param {(circleId: string) => boolean} [a.caughtUpIn]  this device holds what was signed there before it took over; until then nothing is said
 * @param {(kept: {circleId: string, address: string}) => Promise<boolean>} a.resendRetirement  one that stands on the lane here, sent
 *   once more as it is; true when a member was reached
 * @param {(pid: string, root: {epoch: number, proofs: object[], to: string[]}) => Promise<boolean>} a.sendRoot  the hand-over; true when every one of `to`
 *   that is still a live device was sent it
 */
export function createOwedRetirements({ vault, epochOf, nextEpochOf = () => null, circleAddressFor, mayRetire, caughtUpIn = () => true, ownRowOf, introduceAgain, sayRetirement, resendRetirement, sendRoot }) {
  let owed = {};               // persona → { root: { epoch, proofs, to }|null, left: [{ epoch, circleId, address, reveal, upTo, introduced, early?, statement?, ahead? }] }
  const inCeremony = new Set();  // personas whose re-key runs now: it retires by itself, after its rotation
  const said = new Set();        // said since this start, not on the row yet
  const idOf = (k) => `${k.circleId}|${k.address}`;
  const save = () => vault.set(OWED_RETIREMENTS_KEY, JSON.stringify(owed));
  const change = async (pid, next) => {
    if (next.root || next.left.length) owed[pid] = next; else delete owed[pid];
    await save();
  };
  const handRoots = async () => {
    for (const pid of Object.keys(owed)) {
      const root = owed[pid]?.root;
      if (!root || inCeremony.has(pid)) continue;
      if (await sendRoot(pid, root) && owed[pid]?.root === root) await change(pid, { root: null, left: owed[pid].left });
    }
  };
  /** The members were told the address this device presents in the circle. */
  const introduced = async (circleId) => {
    let any = false;
    for (const o of Object.values(owed)) for (const k of o.left) if (k.circleId === circleId && !k.introduced) { k.introduced = true; any = true; }
    if (any) await save();
  };
  const retireOwed = async () => {
    for (const pid of Object.keys(owed)) {
      for (const kept of [...(owed[pid]?.left ?? [])]) {
        if (inCeremony.has(pid)) break;
        const here = circleAddressFor(kept.circleId);
        if (!here || here === kept.address || kept.epoch > (epochOf(pid) ?? Infinity)) continue;
        // the person key that proves the present address is signed there only once this device has caught up
        if (!caughtUpIn(kept.circleId)) continue;
        const onRow = async () => {
          const row = await ownRowOf(kept.circleId);
          return { gone: (row?.retiredAddresses ?? []).some((r) => r?.address === kept.address), stands: [row?.circleAddress, ...(row?.circleAddresses ?? [])].includes(here), onLane: (row?.movedAddresses ?? []).some((m) => m?.to === here) };
        };
        let { gone, stands, onLane } = await onRow();
        if (!gone && !kept.introduced && (!onLane || kept.ahead)) {
          try { if (await introduceAgain(kept.circleId, kept.address)) { await introduced(kept.circleId); ({ gone, stands } = await onRow()); } }
          catch (err) { console.warn(`[ceremony] the members do not know the present address in ${kept.circleId} yet; the one left stays until they do: ${err?.message ?? err}`); }
          if (!kept.introduced) continue;
        }
        if (!gone && stands && await mayRetire(kept.circleId) && !said.has(idOf(kept)) && await sayRetirement(kept, { asKept: true, withEnd: true })) { said.add(idOf(kept)); ({ gone } = await onRow()); }
        // it went out before the move and stands: a member that refused that envelope gets the statement once more
        if (gone && kept.early && !said.has(idOf(kept))) { if (!(await resendRetirement(kept))) continue; said.add(idOf(kept)); }
        if (gone && owed[pid]) await change(pid, { root: owed[pid].root, left: owed[pid].left.filter((k) => k !== kept) });
      }
    }
  };
  let last = Promise.resolve();
  const inTurn = (fn, what) => {
    last = last.then(() => (Object.keys(owed).length ? fn() : undefined))
      .catch((err) => { console.warn(`[ceremony] ${what} a cut-off re-key still owes waits: ${err?.message ?? err}`); });
    return last;
  };
  return {
    /** Read once, at the agent's start, when the personas stand. */
    async load() {
      let kept = {};
      try { kept = JSON.parse((await vault.get(OWED_RETIREMENTS_KEY)) ?? '{}') ?? {}; } catch { kept = {}; }
      owed = {};
      for (const [pid, o] of Object.entries(kept)) {
        const at = epochOf(pid);
        const happened = (e) => at === null || (Number.isInteger(e?.epoch) && (e.epoch <= at || e.epoch === nextEpochOf(pid)));
        const root = o?.root && happened(o.root) ? o.root : null;
        const left = (Array.isArray(o?.left) ? o.left : []).filter((k) => k?.circleId && k.address && k.reveal && happened(k));
        if (root || left.length) owed[pid] = { root, left };
      }
      if (JSON.stringify(owed) !== JSON.stringify(kept)) await save();
    },
    /** Before the move (and again after it, when a cut moved): what this re-key owes. What an earlier one still owes for
     *  another address stays; for the same address the newest cut stands. */
    async keep(pid, { epoch, root = null, left }) {
      inCeremony.add(pid);
      const now = new Set(left.map(idOf));
      await change(pid, {
        root: root ? { epoch, ...root } : null,
        left: [...(owed[pid]?.left ?? []).filter((k) => !now.has(idOf(k))), ...left.map((k) => ({ ...k, epoch }))],
      });
    },
    /** The move did not happen: nothing made for it may ever be sent. */
    async notMoved(pid, epoch) {
      inCeremony.delete(pid);
      const o = owed[pid];
      if (o) await change(pid, { root: o.root?.epoch === epoch ? null : o.root, left: o.left.filter((k) => k.epoch !== epoch) });
    },
    /** The re-key stopped before its move, and the next root is kept: all of it stays for whoever finishes the move. */
    interrupted(pid) { inCeremony.delete(pid); },
    /** This device stood at `stood` and the person moved on by another device's ceremony. What was kept for the move this one
     *  never made is dropped: its cut is from that day, and that ceremony retires the address itself. Not what may have
     *  gone out (`early`): saying the same again changes nothing. */
    async movedOtherwise(pid, stood) {
      const o = owed[pid];
      if (o) await change(pid, { root: (o.root?.epoch ?? 0) > stood ? null : o.root, left: o.left.filter((k) => k.epoch <= stood || k.early) });
    },
    /** A re-key of this persona runs now. */
    running: (pid) => inCeremony.has(pid),
    /** The re-key ran to its end: `retired` was said by it, and the root was handed over or not. */
    async ran(pid, { retired, rootHanded }) {
      inCeremony.delete(pid);
      for (const r of retired) said.add(idOf(r));
      if (rootHanded && owed[pid]?.root) await change(pid, { root: null, left: owed[pid].left });
      await inTurn(retireOwed, 'the retirement');
    },
    /** Something is owed that no running re-key will do itself. */
    owes: () => Object.keys(owed).some((pid) => !inCeremony.has(pid)),
    introduced,
    handRoots: () => inTurn(handRoots, 'the hand-over'),
    retireOwed: () => inTurn(retireOwed, 'the retirement'),
  };
}
