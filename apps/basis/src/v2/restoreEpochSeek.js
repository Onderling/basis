/**
 * A RESTORED DEVICE FINDS THE EPOCH ITS MEMBERS HOLD.
 *
 * A re-key moves a person's per-circle addresses to the next epoch of their circle root; every member then holds the
 * new address and keeps the old one as retired. A recovery file written BEFORE that re-key names the old epoch, so a
 * device restored from it comes back at an address every member refuses ("the key is not on its roster") and listens
 * where nobody writes any more. Its own rows cannot tell it: they never saw the re-key. And the history that would tell
 * it never answers, because the ask itself comes from the retired address (phone walk 2026-12-06).
 *
 * The phrase derives every epoch's root. So while the restore's hold is on (nothing is signed as the person, only asked),
 * a circle with other members whose history did not answer is asked again from the NEXT epoch: the device moves there
 * (it speaks AND listens there), asks, and waits one answer window. The first epoch a member answers at is the one
 * kept; the person's next retire re-keys above it as any re-key does. When no epoch up to the bound answers (the
 * members are all away, or the file was current after all), the device goes back to the epoch it started at.
 *
 * EVERY CEREMONY SEEKS, however short ago the last one found nobody: only a person with the phrase in hand starts one, and
 * a hold lifted since then (by the pod) says nothing of the address. A ceremony that left the seek out re-keyed from an
 * address the members had retired, and the person was cut off.
 *
 * TRIED FIRST are the epochs the person's own roster rows still show live, when the caller can tell them (`first`): the
 * file's rosters carry the one the members held when it was made. They may lie BELOW the start: a device left at an
 * epoch no member holds never finds them by only going up.
 *
 * Only the order and the stopping live here; the move, the ask and the wait are the agent's (realAgent.js).
 */
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';
import { circleIdsFrom } from './enrolForgets.js';

/** How many epochs above the recovery file's a restored device tries before it goes back: each costs one answer window. */
export const RESTORE_EPOCH_SEEK_STEPS = param({ key: 'circle.restoreEpochSeekSteps', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 6 });

/**
 * @param {object} a
 * @param {(epoch: number) => Promise<void>} a.moveTo     move the persona to this epoch (speak and listen there)
 * @param {(epoch: number) => Promise<boolean>} a.answeredAt   ask the held circles from the current epoch; true when a
 *   member answered within the window
 * @param {number} [a.steps]
 * @param {{ info?: Function }} [a.logger]
 * @returns {{ seek: (startEpoch: number, o?: { first?: number[] }) => Promise<{ found: number|null, tried: number[] }>, running: () => boolean }}
 */
export function createRestoreEpochSeek({ moveTo, answeredAt, steps = RESTORE_EPOCH_SEEK_STEPS, logger = console }) {
  if (typeof moveTo !== 'function' || typeof answeredAt !== 'function') throw new Error('createRestoreEpochSeek: moveTo and answeredAt are required');
  let inFlight = null;
  const run = async (startEpoch, first) => {
    const tried = [];
    const max = Math.max(0, Math.floor(Number(steps) || 0));
    const up = Array.from({ length: max }, (_, i) => startEpoch + 1 + i);
    const order = max ? [...new Set([...first, ...up])].filter((e) => Number.isInteger(e) && e >= 0 && e !== startEpoch) : [];
    for (const e of order) {
      tried.push(e);
      await moveTo(e);
      if (await answeredAt(e)) {
        logger.info?.(`[restore-epoch] a member answered at epoch ${e} (this device started at ${startEpoch}): kept`);
        return { found: e, tried };
      }
    }
    if (tried.length) {
      await moveTo(startEpoch);
      logger.info?.(`[restore-epoch] no member answered at epochs ${tried.join(', ')}: back at ${startEpoch}`);
    }
    return { found: null, tried };
  };
  return {
    /** One seek at a time: a second call while one runs gets the running one. */
    seek(startEpoch, { first = [] } = {}) {
      if (!Number.isInteger(startEpoch) || startEpoch < 0) return Promise.resolve({ found: null, tried: [] });
      if (!inFlight) inFlight = run(startEpoch, Array.isArray(first) ? first : []).finally(() => { inFlight = null; });
      return inFlight;
    },
    running: () => inFlight !== null,
  };
}

/*
 * THE RETIRE'S SEEK (the agent's `seekMembersEpoch(…, { everyCircle: true })`, the restore's retire, before its re-key):
 * every circle with a member, held or not, and the epoch this device stands at is asked first (`answeredHere`). A hold
 * answered while the device spoke from an epoch the members retired (who answered is not always a member that admits
 * it) left the seek out, and the re-key then introduced the next address from the retired one: refused at every member's
 * door, the person cut off.
 */

/**
 * DOES A MEMBER ANSWER THIS DEVICE WHERE IT STANDS NOW: each circle is asked (`ask`, every lane), and the circles a
 * catch-up answer came back from within one answer window are returned. A member whose door refuses the address this
 * device speaks from never answers, so an answer is the one sign the address is admitted there; the device cannot know
 * it before it asks. ONLY ANOTHER MEMBER'S ANSWER COUNTS (`from` on a row that is not this self's): the person's own other
 * devices are asked first, and one of them (not tombstoned yet, or the lost one) answers from any epoch, whatever the
 * members' doors say. An answer without `from` counts for nothing. The first answer ends it. Asked twice, at the start
 * and halfway: an ask that overtakes the announcement it follows is refused once.
 *
 * AND ONLY AT THE ADDRESS PRESENTED NOW (`to`): a member that was away answers later what it was asked from an epoch tried
 * before. Counted here, that kept the device at a retired address, and the retire then re-keyed to the epoch the lost
 * phone holds. An answer that does not say where it arrived is taken as before.
 *
 * Every catch-up answer as it lands is handed to `tell` (held or not: who listens is a ceremony asking).
 * @param {object} a
 * @param {(circleId: string) => Promise<object[]>} a.membersOf   the circle's roster rows
 * @param {(circleId: string) => string|null} a.selfRefOf         this device's self in the circle
 * @param {(circleId: string) => string|null} a.addressOf         the address this device presents in the circle now
 * @param {(circleId: string) => void} a.ask                      ask the circle's history (never waits)
 * @param {number} a.waitMs                                       the answer window
 * @returns {{tell: (answer: {circleId: string, lane?: string, from?: string|null, to?: string|null}) => void, answeredHere: (circleIds: string[]) => Promise<Set<string>>}}
 */
export function createMemberAnswers({ membersOf, selfRefOf, addressOf, ask, waitMs }) {
  const listeners = new Set();
  const tell = (answer) => { for (const fn of listeners) { try { fn(answer); } catch { /* a listener never breaks a receive */ } } };
  const answeredHere = async (circleIds) => {
    const want = new Set(circleIds);
    const got = new Set();
    if (!want.size) return got;
    const membersAt = new Map();   // circle → the addresses its OTHER members' rows hold
    for (const c of want) {
      let rows = [];
      try { rows = (await membersOf(c)) ?? []; } catch { rows = []; }
      const me = selfRefOf(c);
      membersAt.set(c, new Set(rows.filter((m) => (m?.webid ?? m?.addr ?? m?.ref) !== me)
        .flatMap((m) => [m?.circleAddress, ...(m?.circleAddresses ?? []).map((x) => (typeof x === 'string' ? x : x?.address))]).filter(Boolean)));
    }
    return new Promise((resolve) => {
      let done = false;
      const timers = [];
      const listen = (a) => {
        if (!want.has(a?.circleId) || typeof a?.from !== 'string' || !membersAt.get(a.circleId)?.has(a.from)) return;
        if (typeof a.to === 'string' && a.to !== addressOf(a.circleId)) return;
        got.add(a.circleId);
        finish();
      };
      function finish() { if (done) return; done = true; listeners.delete(listen); for (const t of timers) clearTimeout(t); resolve(got); }
      listeners.add(listen);
      const askAll = () => { if (!done) for (const c of want) if (!got.has(c)) ask(c); };
      timers.push(setTimeout(askAll, Math.floor(waitMs / 2)), setTimeout(finish, waitMs));
      askAll();
    });
  };
  return { tell, answeredHere };
}

/**
 * The circles a seek asks, by persona: only those with ANOTHER member on their roster (a circle of one has nobody to
 * answer, and its epoch moves with the persona's anyway). A roster that cannot be read counts as no member.
 * @param {object} a
 * @param {string[]} a.circleIds
 * @param {(app: string, op: string, args: object) => Promise<object>} a.callSkill  the agent's waist: pinboard's
 *   `listGroupMembers` reads each roster, and `listMyCircles` the circles this device lists
 * @param {(circleId: string) => string|null} a.selfRefOf
 * @param {(circleId: string) => string} a.pidOf
 * @param {boolean} [a.everyCircle]  the retire's seek: every circle this device lists, held or not, too
 * @returns {Promise<Map<string, string[]>>}  persona → its circles with a member
 */
export async function circlesWithMembersByPersona({ circleIds, callSkill, selfRefOf, pidOf, everyCircle = false }) {
  const byPersona = new Map();
  let mine = [];
  if (everyCircle) { try { mine = circleIdsFrom(await callSkill('pinboard', 'listMyCircles', {})); } catch { mine = []; } }
  for (const c of new Set([...circleIds, ...mine])) {
    let rows = null;
    try { rows = (await callSkill('pinboard', 'listGroupMembers', { groupId: c }))?.members; } catch { rows = null; }
    const me = selfRefOf(c);
    if (!Array.isArray(rows) || !rows.some((r) => { const id = r?.webid ?? r?.addr ?? r?.ref ?? null; return id && id !== me; })) continue;
    const pid = pidOf(c);
    byPersona.set(pid, [...(byPersona.get(pid) ?? []), c]);
  }
  return byPersona;
}
