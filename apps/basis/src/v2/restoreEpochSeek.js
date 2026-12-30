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
 * a circle with other members whose history did not answer is asked from the other epochs' addresses, SIDE BY SIDE, in one
 * answer window for as many as a relay lets one connection hold (otherEpochs.js). The device does not move while it asks. The HIGHEST epoch whose address a
 * member's answer arrives at is the one it moves to; the person's next retire re-keys above it as any re-key does. Not the
 * first: a member who missed the last re-key still admits the epoch before it, and a retire from there goes to the very
 * epoch the lost phone holds. So a search goes on until every member answered, or its window ends. When none answers (the
 * members are all away, or the file was current after all), it stays at the epoch it started at.
 *
 * EVERY CEREMONY SEEKS, however short ago the last one found nobody: only a person with the phrase in hand starts one, and
 * a hold lifted since then (by the pod) says nothing of the address. A ceremony that left the seek out re-keyed from an
 * address the members had retired, and the person was cut off.
 *
 * WHICH EPOCHS: first the highest the person's own roster rows still show live (`first`): the file's rosters carry the one
 * the members held when it was made. Then the ones ABOVE every epoch those rows prove (`above`) or above the start,
 * whichever is higher: a device restored with the phrase alone starts at the first epoch, and one that counted up from
 * there never reached the members (phone walk 2026-12-16). Last the rows' other live ones. Those on the rows may lie BELOW
 * the start: a device left at an epoch no member holds never finds them by only going up.
 *
 * THE LIKELIEST FIRST, IN A ROUND OF THEIR OWN: the two below the highest live one on the rows, that one, the two above what
 * they prove, and where the device stands. The ones below come first: a recovery file made after a re-key shows the epoch of
 * that re-key, and a member who missed it still admits the one below; asked only when nobody answered, that member was never
 * asked once another one answered, and the retire stopped in that circle (2026-12-17). The others are asked when nobody
 * answered there, or a member did not answer yet. A member's phone works through every greeting and
 * every question it gets, also from the addresses it refuses: asked from some sixty at once it came to the right one nine
 * seconds after the window (phone walk 2026-12-16). The second round asks from the likeliest again, first in its list: a
 * member whose greeting comes just after the first window would otherwise reach an address closed again. Both rounds are
 * one search: an answer to the first that comes in the second counts (membersEpoch.js, one question id a seek).
 *
 * Only which epochs are asked, and the one move, live here; the asking is the agent's (membersEpoch.js).
 */
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';
import { b64encode } from '@onderling/core';
import { circleIdsFrom } from './enrolForgets.js';
import { searchAskId, answersAsk } from './ownAsk.js';

/** How many epochs above the recovery file's a restored device asks from: side by side, as many as a relay takes at once. */
export const RESTORE_EPOCH_SEEK_STEPS = param({ key: 'circle.restoreEpochSeekSteps', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 6 });
/** …of which this many above what the rows prove go in the first, small round: one retire missed, or two. */
const LIKELY_STEPS = param({ key: 'circle.restoreEpochSeekLikelySteps', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 2 });
/** How many epochs below the highest live one on the rows go in the first round: a member who missed one re-key, or two. */
const LIKELY_BELOW = param({ key: 'circle.restoreEpochSeekLikelyBelow', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 2 });
/** How long a search waits at most for a member who greeted one of its addresses and has not answered yet, in answer windows. */
const GREETED_WINDOWS = param({ key: 'circle.restoreSeekGreetedWindows', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 4 });
/** How long a search stays open after the first answer at least, also when that one came at the very end of the window. */
export const RESTORE_SEEK_MORE_ANSWERS_MS = param({ key: 'circle.restoreSeekMoreAnswersMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 5_000 });

/**
 * @param {object} a
 * @param {(epoch: number) => Promise<void>} a.moveTo     move the persona to this epoch (speak and listen there)
 * @param {(epochs: number[]) => Promise<{epoch: number|null, everyone: boolean}>} a.answeredAmong   ask from all of these,
 *   where the device stands now: the highest one a member answered at within the window, or null, and whether every member
 *   asked answered
 * @param {number} [a.steps]
 * @param {{ info?: Function }} [a.logger]
 * @returns {{ seek: (startEpoch: number, o?: { first?: number[], above?: number, here?: boolean }) => Promise<{ found: number|null, tried: number[] }>, running: () => boolean }}
 */
export function createRestoreEpochSeek({ moveTo, answeredAmong, steps = RESTORE_EPOCH_SEEK_STEPS, logger = console }) {
  if (typeof moveTo !== 'function' || typeof answeredAmong !== 'function') throw new Error('createRestoreEpochSeek: moveTo and answeredAmong are required');
  let inFlight = null;
  const run = async (startEpoch, first, above, here) => {
    const max = Math.max(0, Math.floor(Number(steps) || 0));
    const from = Math.max(startEpoch, above);
    const up = Array.from({ length: max }, (_, i) => from + 1 + i);
    const [top = null, ...rest] = [...first].sort((a, b) => b - a);
    const asked = (list) => [...new Set(list)].filter((e) => Number.isInteger(e) && e >= 0 && e !== startEpoch);
    const below = top === null ? [] : Array.from({ length: LIKELY_BELOW }, (_, i) => top - 1 - i);
    const likely = max ? [...asked([...below, top, ...up.slice(0, LIKELY_STEPS)]), ...(here ? [startEpoch] : [])] : (here ? [startEpoch] : []);
    const lower = top === null ? [] : Array.from({ length: top }, (_, i) => top - 1 - i);
    const others = max ? asked([...up, ...rest, ...lower]).filter((e) => !likely.includes(e)) : [];
    const tried = [...likely, ...others];
    const opening = likely.length ? await answeredAmong(likely) : { epoch: null, everyone: false };
    let found = opening.epoch;
    if (found !== null && opening.everyone) tried.length = likely.length;
    else if (others.length || found !== null) {   // the likely ones again: a greeting may come just now, a silent member answer
      const again = await answeredAmong(tried);
      if (again.epoch !== null) found = Math.max(found ?? again.epoch, again.epoch);
    }
    if (!tried.length) return { found, tried };
    if (found === null) {
      logger.info?.(`[restore-epoch] no member answered at epochs ${tried.join(', ')}: still at ${startEpoch}`);
      return { found, tried };
    }
    if (found === startEpoch) {
      logger.info?.(`[restore-epoch] the highest epoch a member answered at is ${found}, where this device stands: it stays`);
      return { found, tried };
    }
    await moveTo(found);
    logger.info?.(`[restore-epoch] a member answered at epoch ${found} (this device started at ${startEpoch}): kept`);
    return { found, tried };
  };
  return {
    /** One seek at a time: a second call while one runs gets the running one. `here`: the epoch it stands at is asked too. */
    seek(startEpoch, { first = [], above = -1, here = false } = {}) {
      if (!Number.isInteger(startEpoch) || startEpoch < 0) return Promise.resolve({ found: null, tried: [] });
      if (!inFlight) inFlight = run(startEpoch, Array.isArray(first) ? first : [], Number.isInteger(above) ? above : -1, here).finally(() => { inFlight = null; });
      return inFlight;
    },
    running: () => inFlight !== null,
  };
}

/*
 * THE RETIRE'S SEEK (the agent's `seekMembersEpoch(…, { everyCircle: true })`, the restore's retire, before its re-key):
 * every circle with a member, held or not, and the epoch this device stands at is asked
 * beside the others (`here`): an answer there says one member admits it, not that no other is further on. A hold
 * answered while the device spoke from an epoch the members retired (who answered is not always a member that admits
 * it) left the seek out, and the re-key then introduced the next address from the retired one: refused at every member's
 * door, the person cut off.
 */

/**
 * WHERE DOES A MEMBER ANSWER THIS DEVICE: each circle is asked from several addresses at once, and the highest epoch a
 * catch-up answer arrived at is returned, with whether every member asked answered; null when none did within one answer
 * window (`epochOf` says which epoch an address is). A member whose door refuses the address this
 * device speaks from never answers, so an answer is the one sign the address is admitted there; the device cannot know
 * it before it asks. ONLY ANOTHER MEMBER'S ANSWER COUNTS (`from` on a row that is not this self's): the person's own other
 * devices are asked first, and one of them (not tombstoned yet, or the lost one) answers from any epoch, whatever the
 * members' doors say. An answer without `from` counts for nothing. The window ends when every member asked has
 * answered, and never within `moreMs` of the first answer: one who is further on may be slower. Asked twice, at the start
 * and halfway, then only who has not answered: an ask that overtakes the announcement it follows is refused once. Every
 * question takes its turn at the relay (20 a second), and what a retire says next waits behind them.
 *
 * A GREETING IS A SIGN, NOT AN ANSWER: a member's door greets back only an address it admits. So while a member who greeted an
 * address asked from has not answered, the window stays open for them, up to `greetedMs` from the start. What counts is still
 * the answer alone. SO IS AN ANSWER TO AN EARLIER SEARCH of this start, arriving at an address asked from now: the member is
 * working through what it was asked before (a member who was away at the last press gets it all at once when back), and a
 * session that stands from then brings no new greeting. It never counts as found (it says what was admitted then); it only
 * keeps the window open for that member, within the same `greetedMs` (2026-12-17: in CI the second press closed its first
 * window while the member was still answering the first press, and never found her).
 *
 * A MEMBER HAS ANSWERED WHEN THEY DID IN EVERY LANE ASKED (`lanes`): the one answer finds the epoch, but the retire waits for
 * the other too, and it comes to the address asked from. Ended on the first, a search closed those addresses with the last
 * circle's key answer still on its way, and a busy member did not get to the next question in time (2026-12-26). A member who
 * answered in one lane is on their way with the other: waited for as one who greeted, within the same `greetedMs`.
 *
 * AND ONLY AT AN ADDRESS ASKED FROM NOW (`to`): a member that was away answers later what it was asked before. Counted
 * here, that kept the device at a retired address, and the retire then re-keyed to the epoch the lost phone holds. An
 * answer that does not say where it arrived says nothing of any epoch, and counts for none.
 *
 * AND ONLY AN ANSWER TO THIS SEARCH (`asker`, ownAsk.js): a member keeps what it could not deliver, also what the person's former
 * phone asked. It comes as soon as this device listens at that address, and says what was admitted then, not now. Each
 * search has an id of its own (`newSearch`), its questions carry it and the answer repeats it; a search asked in rounds
 * hands the same id to each (`asker`), so a slow member's answer to the first counts in the next. A member whose app does
 * not repeat it counts as one that did not answer.
 *
 * Every catch-up answer as it lands is handed to `tell` (held or not: who listens is a ceremony asking).
 * @param {object} a
 * @param {(circleId: string) => Promise<object[]>} a.membersOf   the circle's roster rows
 * @param {(circleId: string) => string|null} a.selfRefOf         this device's self in the circle
 * @param {string} a.askerId                                      this start's ask id
 * @param {() => string[]} [a.lanes]                              the lanes each question asks; none: any answer is a whole one
 * @param {number} a.waitMs                                       the answer window
 * @param {number} [a.moreMs]                                     how long it stays open after the first answer, at least
 * @param {number} [a.greetedMs]                                  how long, at most, for a member who greeted and has not answered
 * @returns {{tell: (answer: {circleId: string, lane?: string, from?: string|null, to?: string|null, asker?: string|null}) => void,
 *   greeted: (greeting: {from?: string|null, to?: string|null}) => void,
 *   newSearch: () => string,
 *   answeredAt: (circleIds: string[], a: {epochOf: (circleId: string, address: string) => number|null, ask: (membersAt: Map<string, Set<string>>, asker: string) => void, asker?: string}) => Promise<{epoch: number, everyone: boolean, at: Array<{circleId: string, epoch: number, from: string}>}|null>}}
 *   `at`: every member address that answered, and at which epoch, the lower ones too; `asker`: the search's id (a new one
 *   when left out)
 */
export function createMemberAnswers({ membersOf, selfRefOf, askerId, lanes = () => [], waitMs, moreMs = RESTORE_SEEK_MORE_ANSWERS_MS, greetedMs = GREETED_WINDOWS * waitMs }) {
  const listeners = new Set();
  const greetings = new Set();   // who hears a greeting: the searches that run
  const greeted = (greeting) => { for (const fn of greetings) { try { fn(greeting); } catch { /* as above */ } } };
  const tell = (answer) => { for (const fn of listeners) { try { fn(answer); } catch { /* a listener never breaks a receive */ } } };
  /** circle → the addresses its OTHER members' rows hold, each with whose it is. */
  const membersAddresses = async (circleIds) => {
    const at = new Map();
    for (const c of circleIds) {
      let rows = [];
      try { rows = (await membersOf(c)) ?? []; } catch { rows = []; }
      const me = selfRefOf(c);
      const refOf = (m) => m?.webid ?? m?.addr ?? m?.ref;
      at.set(c, new Map(rows.filter((m) => refOf(m) !== me)
        .flatMap((m) => [m?.circleAddress, ...(m?.circleAddresses ?? []).map((x) => (typeof x === 'string' ? x : x?.address))].filter(Boolean).map((address) => [address, `${c} ${refOf(m)}`]))));
    }
    return at;
  };
  const newSearch = () => searchAskId(askerId, b64encode(globalThis.crypto.getRandomValues(new Uint8Array(9))));
  const answeredAt = async (circleIds, { epochOf, ask, asker = newSearch() }) => {
    const want = [...new Set(circleIds)];
    if (!want.length) return null;
    const whoseAt = await membersAddresses(want);
    const silent = new Set([...whoseAt.values()].flatMap((whose) => [...whose.values()]));   // who has not answered yet
    const owes = new Map();   // who answered in one lane → the lanes still to come
    const open = (who) => silent.has(who) || owes.has(who);
    /** circle → the addresses of its members who have not answered in every lane. */
    const toAsk = () => new Map([...whoseAt].map(([c, whose]) => [c, new Set([...whose].filter(([, who]) => open(who)).map(([address]) => address))]).filter(([, at]) => at.size));
    return new Promise((resolve) => {
      let done = false; let highest = null; let soon = true;   // soon: the first answer is less than `moreMs` ago
      let over = false;   // the window ended
      const at = new Map();   // every answer, once per member address and epoch
      const timers = [];
      const coming = new Set();   // who greeted an address asked from
      let late = false;           // and the longest wait for them is over
      /** Ended by the answers: everybody's, or the window's end with nobody on their way. Never within `moreMs` of the first. */
      const ended = () => (highest === null || !soon) && ((highest !== null && !silent.size && !owes.size) || (over && (late || (!owes.size && ![...silent].some((who) => coming.has(who))))));
      const finish = () => { if (done || !ended()) return; done = true; listeners.delete(listen); greetings.delete(greet); for (const t of timers) clearTimeout(t); resolve(highest === null ? null : { epoch: highest, everyone: !silent.size, at: [...at.values()] }); };
      function listen(a) {
        if (typeof a?.from !== 'string' || !whoseAt.get(a.circleId)?.has(a.from)) return;
        const epoch = typeof a.to === 'string' ? (epochOf(a.circleId, a.to) ?? null) : null;
        if (epoch === null) return;
        if (a.asker !== asker) {   // an earlier search's answer: a sign they are on their way, never a find
          if (a.asker !== null && answersAsk(a.asker, askerId)) coming.add(whoseAt.get(a.circleId).get(a.from));
          return;
        }
        if (highest === null) timers.push(setTimeout(() => { soon = false; finish(); }, moreMs));
        highest = Math.max(highest ?? epoch, epoch);
        at.set(`${a.circleId} ${epoch} ${a.from}`, { circleId: a.circleId, epoch, from: a.from });
        const who = whoseAt.get(a.circleId).get(a.from);
        const left = (owes.get(who) ?? (silent.has(who) ? lanes() : [])).filter((l) => l !== a.lane);
        silent.delete(who);
        if (left.length) owes.set(who, left); else owes.delete(who);
        finish();
      }
      function greet({ from = null, to = null } = {}) {
        for (const [c, whose] of whoseAt) if (whose.has(from) && typeof to === 'string' && (epochOf(c, to) ?? null) !== null) coming.add(whose.get(from));
      }
      listeners.add(listen); greetings.add(greet);
      const again = () => { if (!done) ask(toAsk(), asker); };
      timers.push(setTimeout(again, Math.floor(waitMs / 2)), setTimeout(() => { over = true; finish(); }, waitMs), setTimeout(() => { late = true; finish(); }, Math.max(waitMs, greetedMs)));
      again();
    });
  };
  return { tell, greeted, answeredAt, newSearch };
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
