/**
 * HAS THE HISTORY ANSWERED: what a device restored from the phrase may sign, and the wait for it. The hold itself (which
 * circle is held in which lane, what counts as an answer) is `v2/restoreHold.js`; this is its one composition over the
 * device: the record it keeps across starts, who is asked, and how long a ceremony waits.
 */
import { createRestoreHold, HISTORY_LOADING, heldRetireAnswer } from '../../v2/restoreHold.js';
import { answersAsk } from '../../v2/ownAsk.js';
import { createMemberAnswers } from '../../v2/restoreEpochSeek.js';
import { createHeldCircleAsk } from '../../v2/heldCircleHeard.js';
import { MEMBERSHIP_LANE } from '../../v2/membershipManifest.js';
import { GOVERNANCE_KIND } from '../../v2/governanceLog.js';
import { KEY_LANE } from '../../v2/keyManifest.js';
import { ITEMS_LANE } from '../../v2/itemsManifest.js';
import { CHAT_LANE } from '../../v2/chatManifest.js';

const RESTORE_HOLD_KEY = 'restore-hold';   // {restoreAt, lifted, founded, alone, retirePending}: one record per restore
const LANES = [MEMBERSHIP_LANE, GOVERNANCE_KIND, KEY_LANE, ITEMS_LANE, CHAT_LANE];

/**
 * @param {object} a
 * @param {{get: Function, set: Function}} a.vault         where the hold's record is kept
 * @param {() => Promise<*>} a.restoredAt                  when this start's phrase restore was; null when it is none
 * @param {boolean} a.addedBeside                          this device was added beside one the person still holds
 * @param {() => Promise<object>} a.memberships            the circles on the registry, by id
 * @param {(circleId: string) => Promise<object[]>} a.siblingRowsOf  the person's own other devices in that circle's persona
 * @param {(circleId: string) => Promise<object[]|undefined>} a.membersOf  the circle's roster; not an array: not readable
 * @param {(circleId: string) => ?string} a.ownRefOf       this device's own ref on that roster, null when it has none
 * @param {(circleId: string) => string} a.selfRefOf       this device's self in the circle
 * @param {string} a.askerId                             this start's ask id (ownAsk.js)
 * @param {(circleId: string) => Promise<boolean>} a.ownAddressUsedElsewhere  the lane shows the address was another device's
 * @param {() => void} a.hydrateAgain                      read the pod again now
 * @param {Function} a.seek                                look for the members at the root's other epochs (membersEpoch.js)
 * @param {number} a.waitMs                                how long a member gets to answer
 * @param {() => string[]} [a.signedLanes]                 the lanes a ceremony signs in (the membership and key rails' kinds)
 * @param {() => boolean} [a.hasConnectionPoint]           whether the person's own address has a connection point
 * @param {() => Promise<object>} [a.circleNames]          the circles' names, by id, for a retire's refusal
 * @param {() => Promise<string[]>} [a.aloneOffer]         the circles the recovery file listed with only this person
 */
export async function createRestoreAnswers({ vault, restoredAt, addedBeside, memberships, siblingRowsOf, membersOf, ownRefOf, selfRefOf, askerId, ownAddressUsedElsewhere, hydrateAgain, seek, waitMs,
  signedLanes = () => [], hasConnectionPoint = () => false, circleNames = async () => ({}), aloneOffer = async () => [] }) {
  // The first start after a phrase restore marks the hold, keyed by the restore's own time (the key check it sealed); a
  // device restored before the mark existed, or whose hold lifted, is not held. While held, nothing is signed as an
  // address the registry dates before the restore, until the history read answered.
  let mark = null;
  try { const raw = await vault.get(RESTORE_HOLD_KEY); mark = raw ? JSON.parse(raw) : null; } catch { mark = null; }
  const restoreAt = await restoredAt();
  if (restoreAt && mark?.restoreAt !== restoreAt) {
    // DUE TO RETIRE from the first start: the other devices still count as the person until a retire goes through
    // (it clears this), so Today's card asks for it from the restore on, not only after a retire was tried and held.
    // Not on an ADDED device: its card would retire the device the person still holds
    mark = { restoreAt, lifted: null, retirePending: !addedBeside };
    try { await vault.set(RESTORE_HOLD_KEY, JSON.stringify(mark)); } catch { /* held for this start at least */ }
  }
  const founded = new Set(Array.isArray(mark?.founded) ? mark.founded : []);
  const alone = new Set(Array.isArray(mark?.alone) ? mark.alone : []);
  // what the mark holds besides its start copy, kept live so a write after a lift never writes the lift away
  let lifted = mark?.lifted ?? null;
  // A RETIRE THE HOLD STOPPED (replaceDevice answered history-loading): Today says the retire is unfinished, also after a
  // restart, until a retire goes through. Kept in the hold's own mark (one record, no store of its own).
  let retirePending = mark?.retirePending === true;
  /** Write the mark as it stands; a write that fails leaves it standing for this start at least. */
  const keep = async () => {
    try { await vault.set(RESTORE_HOLD_KEY, JSON.stringify({ ...(mark ?? {}), founded: [...founded], alone: [...alone], lifted, retirePending })); } catch { /* this start only */ }
  };
  // who hears the hold change (a retire left unfinished or finished, the hold lifted): Today's head, whichever door acted
  const listeners = new Set();
  const changed = () => { for (const fn of listeners) { try { fn(); } catch { /* one listener never stops another */ } } };
  const onChanged = (fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
  const markRetirePending = async (pending) => {
    const first = mark && !pending && !mark.retiredHere;   // the first retire from here: kept, also where none was due (an added device)
    if (!mark || (!first && retirePending === (pending === true))) return;   // a device not restored has no retire to finish
    retirePending = pending === true; if (first) mark.retiredHere = true;   // what `retireAgainIfUsed` waits for
    await keep();
    changed();
  };
  // the retire went to an address the lost phone holds (membershipRail.js): one more press
  const retireAgainIfUsed = async (circleIds) => { if (mark?.retiredHere) for (const c of circleIds) if (await ownAddressUsedElsewhere(c)) return markRetirePending(true); };

  const restoreHold = createRestoreHold({
    held: !!mark && !mark.lifted,
    // A circle on the registry may have history; one that is not has none to fork. The membership's date cannot tell a
    // circle joined since the restore from an old one: every facet written restamps it (setCircleMembership), and a
    // restore writes facets. So every registry circle is held, the safe side. A circle FOUNDED here meanwhile is the one
    // exception the hold knows itself: its creation passed this same check (not on the registry yet), so its address has
    // no earlier history; the hold remembers it, here in its own mark, so a restart does not hold the founder again.
    hadHistory: async (circleId) => { try { return !!(await memberships())?.[circleId]; } catch { return true; } },
    // A POD COPY CAN BE SHORT OR OLD: after the read, a circle with someone else who can answer (the person's own other
    // device, or another row on its roster) waits the answer window for their catch-up before this device signs there.
    // Not readable yet (early in the start, the roster unread) → waits: the safe side. Every own device with an address
    // counts, the lost phone too (its row stays until the retire): the hold cannot tell it from a live tablet, so a
    // restore nearly always waits ONE window, and what it held is tried again by itself when the window ends.
    settleMs: waitMs,
    // the window starts at the later of the read and the first transport that answered: a read before any connect
    // does not spend it with nobody able to answer (connectPeerTransport calls `connected()`)
    connected: false,
    hasOthers: async (circleId) => {
      if ((await siblingRowsOf(circleId)).some((d) => d?.address)) return true;
      const rows = await membersOf(circleId);
      if (!Array.isArray(rows)) throw new Error('the roster is not readable');
      const me = ownRefOf(circleId);
      return rows.some((r) => { const id = r?.webid ?? r?.addr ?? null; return id && id !== me; });
    },
    founded: [...founded],
    onFounded: (circleId) => { founded.add(circleId); void keep(); },
    alone: [...alone],
    onAlone: (circleId) => { alone.add(circleId); void keep(); },
  });
  restoreHold.onLift(async (by) => {
    lifted = { by, at: new Date().toISOString() };
    await keep();
    changed();
  });
  // a circle's creation on the membership lane is a founding (restoreHold.js); every other statement is only checked
  const mayChain = (circleId, lane, { kind } = {}) => restoreHold.mayChain(circleId, lane, { founding: lane === MEMBERSHIP_LANE && kind === 'create' });

  // The shells' lane table hands the asker (circleLanes.restoreHoldHooks): a held ceremony asks exactly the lanes it waits on.
  let catchUp = null;
  const setCatchUp = (fn) => { catchUp = typeof fn === 'function' ? fn : null; };
  /** Ask one held circle's history for `lanes`: the person's own other devices first (they share the person's row, so a
   *  member walk never asks them), then the members. Never waits. */
  const askHeldCircle = async (circleId, lanes) => {
    let own = [];
    try { own = (await siblingRowsOf(circleId)).map((d) => d.address).filter(Boolean); } catch { own = []; }
    Promise.resolve(catchUp?.(circleId, lanes, { own })).catch(() => {});
  };
  /** Ask a held circle's history in the lanes besides membership and keys, each one still held there (membersEpoch.js). */
  const askHistory = async (circleId) => { for (const lane of [GOVERNANCE_KIND, ITEMS_LANE, CHAT_LANE]) if ((await restoreHold.heldOf([circleId], [lane])).length) askHeldCircle(circleId, [lane]); };
  /**
   * A HELD CEREMONY WAITS FOR ITS ANSWERS: the circles of `circleIds` still held in the lanes it signs in (membership for
   * the revokes, the key lane for the rotations) are asked now, and the ceremony waits the catch-up's window for them.
   * Returns the circles still held after that: none → it may sign; any → it signs nothing and says why. With the owner
   * `root` (a ceremony), circles nobody answered are asked again from the root's other epochs (restoreEpochSeek.js); a retire (`sought`) asks all.
   */
  const awaitAnswers = async (circleIds, lanes, { root = null, sought = null } = {}) => {
    const held = await restoreHold.heldOf(circleIds, lanes);
    if (!held.length) return held;
    hydrateAgain();   // the person acts now: the pod is read again now, not at the end of a growing back-off
    const left = await restoreHold.askUntilAnswered(circleIds, lanes, waitMs, askHeldCircle);
    if (!left.length || !root) return left;
    if (!(await seek(left, root, { everyCircle: Boolean(sought), sought }))) return restoreHold.heldOf(circleIds, lanes);   // in vain: the pod may have answered meanwhile
    return restoreHold.askUntilAnswered(circleIds, lanes, waitMs, askHeldCircle);
  };
  /**
   * WHAT A HELD CEREMONY ANSWERS (restoreHold.js HISTORY_LOADING): the removal says how many circles; a retire names them,
   * offers the ones the person may say they were alone in, says which devices it tombstoned already, and stays pending on
   * Today until a retire goes through.
   */
  const heldAnswer = async (still, { retire = false, tombstoned = {}, sought = null } = {}) => {
    const noConnectionPoint = !hasConnectionPoint();
    if (!retire) return { ok: false, outcome: HISTORY_LOADING, error: HISTORY_LOADING, held: still.length, noConnectionPoint };
    console.info(`[replace-device] refused: ${HISTORY_LOADING} (${still.length} circle(s) whose history did not answer)`);
    let names = {};
    try { names = (await circleNames()) ?? {}; } catch { names = {}; }
    await markRetirePending(true);
    return heldRetireAnswer({ circles: still, names, offered: [...await aloneOffer()], noConnectionPoint, tombstoned, silentIn: sought?.silentIn ?? null });
  };
  /**
   * THE ONE HISTORY REFUSAL both ceremonies run (the removal and the retire): in the lanes they sign, are any of
   * `circleIds` held? Then `before` runs once (the retire's registry tombstones, which chain from nothing), the ceremony
   * waits for the answers (`awaitAnswers`), and what is still held is refused in `heldAnswer`'s words. Null: it may sign.
   */
  const historyRefusal = async (circleIds, { root = null, sought = null, retire = false, before = null } = {}) => {
    const lanes = signedLanes();
    if (!(await restoreHold.heldOf(circleIds, lanes)).length) return null;
    const tombstoned = before ? await before() : {};
    const still = await awaitAnswers(circleIds, lanes, { root, sought });
    return still.length ? heldAnswer(still, { retire, tombstoned, sought }) : null;
  };
  // the highest epoch a member answers this device at (restoreEpochSeek.js `createMemberAnswers`); every catch-up answer is told
  const memberAnswers = createMemberAnswers({ membersOf: async (c) => (await membersOf(c)) ?? [], selfRefOf, askerId, lanes: signedLanes, waitMs });
  /** A catch-up answer came in. Every one is told, whether or not the hold still waits for it (a ceremony asks whether a
   *  member answers HERE); the hold counts only an answer to this start's own asks (ownAsk.js). */
  const answered = (circleId, lane, from = null, to = null, asker = null) => {
    memberAnswers.tell({ circleId, lane, from, to, asker });
    if (lane === MEMBERSHIP_LANE) retireAgainIfUsed([circleId]).catch(() => {});
    return answersAsk(asker, askerId) ? restoreHold.answerCircle(circleId, lane) : false;
  };
  // …and again when someone in a held circle is heard (heldCircleHeard.js): a member who was offline at the start
  const heldCircleAsk = createHeldCircleAsk({
    held: () => restoreHold.status().held === true,
    heldLanes: (circleId, lanes) => restoreHold.heldLanes(circleId, lanes),
    lanes: () => LANES,
    ask: askHeldCircle,
  });

  return { restoreHold, mayChain, awaitAnswers, historyRefusal, heldAnswer, memberAnswers, heldCircleAsk, setCatchUp, onChanged, markRetirePending, retireAgainIfUsed, askHeldCircle, askHistory, answered, retirePending: () => retirePending };
}
