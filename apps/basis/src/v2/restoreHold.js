/**
 * restoreHold — a restored device does not sign as an address that already has history until it holds that history.
 *
 * A restored device re-derives the person's address keys from the phrase. Every statement it signs in a circle is
 * chained to that address's previous statement in that lane (its `parentHash`), as this device's own log knows it.
 * Before the history came back, the log knows nothing, so the statement chains from nothing (or from an old head) —
 * and the address then has two statements off one parent: the fork every member's device answers by distrusting the
 * address ("your key signed two different versions of your history"). That is what the walks of 2026-11-29/30 left
 * behind on the phone (the restore listed 0 entries, the retire signed anyway).
 *
 * So the device HOLDS: while it is restored and nothing has answered, nothing is signed as an address the registry
 * lists in that circle. Two kinds of answer lift it:
 *   - THE POD, for every circle at once: `read` (the history came back, its tail included: sign from the real heads).
 *     `empty` (no mirror on the pod) lifts nothing: the earlier device may have had the mirror off, and the members
 *     hold the chains, so those circles wait for a catch-up. `failed` (the read threw, or the head is there while the
 *     log listed nothing) keeps holding, and the read is tried again;
 *   - A CATCH-UP, per circle and per lane: another member's device, or the person's own other device, answered this
 *     device's catch-up for that lane in full (a pull-all batch, or a replay that ended without "more", or an answer
 *     that it holds nothing there). An answer that does not cover a lane lifts nothing for that lane.
 * A circle nobody can answer for (a solo founder without a pod) stays held, and the words say what would lift it.
 *
 * A CIRCLE FOUNDED WHILE HELD is not held: its address has no history before its own creation, so nothing can fork.
 * Only a real founding counts: the creation passes the same check as any statement (the registry did not list the
 * circle at that moment), and from then on every lane of that circle chains, also after the founding wrote its registry
 * row. The founded circles are handed to the caller (`onFounded`) to keep in the hold's own mark, and come back at the
 * next start (`founded`), so a restart between the creation and the first invite does not hold the founder again.
 * A creation for a circle the registry already lists is no founding: it is held like any other statement.
 *
 * A POD COPY CAN BE SHORT OR OLD (the lost phone signed after its last flush; a host serves an earlier copy): with a
 * settle window (`settleMs`, the answer window), the pod's `read` does not lift at once. For that window a circle with
 * someone else who can answer (`hasOthers`: a member, or the person's own other device) stays held per lane until their
 * catch-up answered it, so the first act there chains from the newer head they bring; a circle nobody else can answer
 * for is free at once (the pod is all there is). The window runs from the later of the read and the first connect
 * (`connected()`): a read that answers before any transport is up does not spend it with nobody able to answer. When the window ends the hold lifts everywhere: a circle whose others
 * were all offline can still fork (narrowed, not closed), and the way back for a person marked out is the net.
 *
 * A CIRCLE THE PERSON SAYS THEY WERE ALONE IN (`answerAlone`): nobody can ever answer for a circle with no pod and no
 * other member, so the person's word lifts it, for that circle only, in every lane. Only for a circle the caller proposed
 * (the recovery file lists it with only this person) and only while it is still held: the caller checks both. Kept in
 * the hold's mark like a founding (`alone`, `onAlone`), so a restart does not hold it again.
 *
 * The hold never drops a person's act in silence: what was held is tried again whenever an answer arrives
 * (`onAnswer`). More ways to lift it (an explicit choice) are one more `lift(reason)` call.
 */

/**
 * Whether a membership act another device of this person handed the point is a FOUNDING the hold lets through: a
 * creation its sender marked as founded there and then, for a circle the point's own lane holds nothing of. The caller
 * has checked the sender is one of the person's own devices (a flag alone founds nothing).
 * @param {object} act  the handed act ({ kind, circleId, founding })
 * @param {Array} laneStatements  what the point's own membership lane holds for that circle
 */
export function isHandedFounding(act, laneStatements) {
  return act?.kind === 'create' && act?.founding === true && typeof act?.circleId === 'string' && act.circleId !== ''
    && Array.isArray(laneStatements) && laneStatements.length === 0;
}

/**
 * Whether the alone answer says a circle's CREATION again: only for a circle the recovery file names this person admin
 * of (`aloneAdmin`, recoveryBootstrap `aloneAsAdminOf`) and only while the lane holds no creation. A pod or a member that
 * gave the lane back brought the original, and then nothing is said.
 * @param {string} circleId
 * @param {{aloneAdmin?: string[], laneStatements?: Array<{kind?: string}>}} o
 */
export function saysCreationAgain(circleId, { aloneAdmin = [], laneStatements = [] } = {}) {
  return typeof circleId === 'string' && circleId !== '' && Array.isArray(aloneAdmin) && aloneAdmin.includes(circleId)
    && !(Array.isArray(laneStatements) ? laneStatements : []).some((b) => b?.kind === 'create');
}

/**
 * A FOUNDER ALONE IN THEIR CIRCLE, RESTORED WITHOUT A POD, got its lane back from nobody: no creation, so no founder,
 * and they came back a plain member of their own circle (the Samsung, 2026-12-08). On their alone answer the creation is
 * said again, from this device's address now, ONLY where the file names them admin and the lane holds no creation (a
 * pod or a member that gave the lane back brought the original, and nothing is said). The founder gate takes it as it
 * takes a new circle's (no admissions here), and every later joiner folds the same. Was the answer false (someone holds
 * the original lane), the same person's creation adds no one: the founder set is that person either way.
 *
 * THE SAME CREATION: it signs the facts the recovery file kept (foundingFacts.js `keptPair`: the nonce, the first person
 * key), so it still gives the circle's id; a fresh nonce, or the person key held now, would not.
 *
 * @param {string} circleId
 * @param {object} d   the agent's seams: `emit`/`read` (the membership lane), `kept(key)` (a parsed host-vault value),
 *   `keys` ({aloneAdmin, foundings}), `from` (the circle's self), `addressAndProof()`, `wordAt(address, version)`, `handle()`, `identity` (the self's
 *   member key), `foundings` (foundingFacts.js), `commitmentFor`, `joinPairFor`, `statementOf` (circles `creationStatement`)
 */
export async function resayCreation(circleId, d) {
  try {
    if (typeof d.emit !== 'function' || typeof d.read !== 'function') return;
    const { bodies } = await d.read(circleId);
    if (!saysCreationAgain(circleId, { aloneAdmin: (await d.kept(d.keys.aloneAdmin)) ?? [], laneStatements: bodies ?? [] })) return;
    const a = { groupId: circleId };
    let wordFor = () => null;
    try {
      const { address, proof } = d.addressAndProof();
      a.circleAddress = address;
      if (proof) a.circleAddressProof = proof;
      wordFor = (version) => d.wordAt?.(address, version) ?? null;
    } catch { /* unproven: the row keeps the address the trail has */ }
    try { const h = await d.handle(); if (typeof h === 'string' && h.trim()) a.peerDisplay = h.trim(); } catch { /* nameless */ }
    let kept = null;
    try { kept = ((await d.kept(d.keys.foundings)) ?? {})[circleId] ?? null; } catch { kept = null; }
    const pair = d.foundings.keptPair({ circleId, from: d.from, kept, identity: d.identity, commitmentFor: d.commitmentFor });
    // the word by the key the pair names (the id is made from it), not by the one held now
    const word = wordFor(pair ? kept.personKey.version : null);
    if (word) a.memberProof = word;
    await d.emit(d.statementOf(pair ? () => pair : d.joinPairFor, a, d.from));
    console.info(`[restore] the creation of ${circleId} said again: alone, the file names this person admin, the lane held none`);
  } catch (err) { console.warn(`[restore] the creation of ${circleId} was not said again: ${err?.message ?? err}`); }
}

/**
 * What a retire answers that may not sign yet: the circles by name (the finish screen's own line), of those the ones the
 * recovery file lists with only this person (the screen proposes them, one tap lifts them), whether this device has no
 * connection point (the others cannot reach it, so the screen says why), and the devices tombstoned all the same.
 * …and, per held circle, the members who did not answer the press there (`silent`), so the person knows whom to wait for.
 * @param {{circles: string[], names?: object, offered?: string[], noConnectionPoint: boolean, tombstoned: object, silentIn?: Map<string, Map<string, string|null>>}} a
 */
export function heldRetireAnswer({ circles, names = {}, offered = [], noConnectionPoint, tombstoned, silentIn = null }) {
  // who did not answer in each held circle (`silentIn`: circle → member → name, the press's own record), names only
  const silentOf = (id) => { const m = silentIn?.get?.(id); return m?.size ? { silent: [...m.values()] } : {}; };
  const heldCircles = circles.map((id) => ({ id, name: typeof names?.[id] === 'string' && names[id] ? names[id] : null, ...silentOf(id) }));
  return {
    ok: false, outcome: HISTORY_LOADING, error: HISTORY_LOADING, held: circles.length, heldCircles,
    aloneCircles: heldCircles.filter((c) => offered.includes(c.id)), noConnectionPoint, tombstoned: Object.keys(tombstoned),
  };
}

/** The code an act answers with while the hold is on; the ceremonies word it (`circle.<ceremony>.outcome_history_loading`). */
export const HISTORY_LOADING = 'history-loading';

/**
 * The pod's answers that lift the hold. Only `read`: an EMPTY mirror beside a registry that lists circles says the
 * earlier device had the mirror off (My data can turn it off), not that its addresses have no history — the members
 * hold their chains, so those circles wait for a catch-up answer, as on a device without a pod (Fable, 2026-11-30).
 */
const LIFTING = new Set(['read']);

/**
 * @param {object} o
 * @param {boolean} o.held  this device was restored and nothing has lifted the hold yet (a mark from this restore)
 * @param {(circleId: string) => Promise<boolean>} o.hadHistory  whether the self's address in this circle may have
 *        history (it is on the registry). Unknown → true: holding is the safe side.
 * @param {string[]} [o.founded]  the circles founded while this hold was on, from its mark (a restart)
 * @param {(circleId: string) => void} [o.onFounded]  a circle was founded while held: keep it in the mark
 * @param {string[]} [o.alone]  the circles the person said they were alone in, from its mark (a restart)
 * @param {(circleId: string) => void} [o.onAlone]  the person said so for a circle: keep it in the mark
 * @param {(circleId: string) => Promise<boolean>} [o.hasOthers]  whether anyone else can answer for this circle (a member,
 *        the person's own other device). Unknown (throws) → true: waiting is the safe side.
 * @param {number} [o.settleMs]  after the pod's `read`, how long a circle with others waits for their catch-up; 0 = none
 * @param {boolean} [o.connected]  a transport is up already. false = the window waits for `connected()`: a read that
 *        answered before the first connect does not spend the window with nobody able to answer
 * @param {(fn: Function, ms: number) => any} [o.setTimer]
 * @param {{info?: Function}} [o.logger]
 */
export function createRestoreHold({ held = false, hadHistory = async () => true, founded = [], onFounded = null, alone = [], onAlone = null, hasOthers = async () => true, settleMs = 0, connected = true, setTimer = (fn, ms) => { const t = setTimeout(fn, ms); t?.unref?.(); return t; }, logger = console } = {}) {
  let on = held === true;
  let settling = false;   // the pod read: circles with others wait the window for their catch-up
  let transportUp = connected === true;   // the window runs from the later of the read and the first connect
  let windowStarted = false;
  let settledBy = null;
  const foundedHere = new Set(Array.isArray(founded) ? founded.filter((c) => typeof c === 'string' && c) : []);
  const aloneHere = new Set(Array.isArray(alone) ? alone.filter((c) => typeof c === 'string' && c) : []);
  let lastAnswer = null;
  let liftedBy = on ? null : 'not-restored';
  const answered = new Map();   // circleId → Set(lane) — the lanes a catch-up answered in full, while held
  const liftListeners = new Set();
  const answerListeners = new Set();
  let waiters = [];

  const tell = (set, ...args) => {
    for (const cb of set) { try { Promise.resolve(cb(...args)).catch(() => {}); } catch { /* a listener never wedges the hold */ } }
  };

  function lift(reason) {
    if (!on) return false;
    on = false;
    settling = false;
    liftedBy = String(reason || 'lifted');
    logger.info?.(`[restore-hold] lifted: ${liftedBy}`);
    const w = waiters; waiters = [];
    for (const resolve of w) resolve(true);
    tell(liftListeners, liftedBy);
    tell(answerListeners, { all: true, by: liftedBy });
    return true;
  }

  // the window starts once the read answered AND a transport is up, whichever came last; once
  function startWindow() {
    if (windowStarted || !settling || !transportUp || !on) return;
    windowStarted = true;
    const by = settledBy;
    logger.info?.(`[restore-hold] the history read answered ${by}: circles with others wait ${settleMs} ms for their catch-up`);
    setTimer(() => { lift(`answer:${by}`); }, settleMs);
  }

  const laneAnswered = (circleId, lane) => answered.get(circleId)?.has(lane) === true;
  /** `circleId` is founded here: no lane of it is held from now on, and the mark keeps it past a restart. */
  function found(circleId, how) {
    if (foundedHere.has(circleId)) return;
    foundedHere.add(circleId);
    logger.info?.(`[restore-hold] ${circleId.slice(0, 12)}: ${how}, so not held`);
    try { onFounded?.(circleId); } catch { /* kept for this start at least */ }
  }

  return {
    /** The pod's answer: `read` lifts the hold everywhere; `empty`, `failed` (or anything else) keep it. */
    answer(outcome) {
      lastAnswer = outcome;
      if (LIFTING.has(outcome)) {
        if (!(settleMs > 0) || !on) return lift(`answer:${outcome}`);
        if (settling) return false;   // a second read in the window: the window already runs
        settling = true;
        settledBy = outcome;
        startWindow();
        tell(answerListeners, { all: true, by: `settling:${outcome}` });   // what has nobody else to wait for is tried again
        return false;
      }
      if (on) logger.info?.(`[restore-hold] still held: the history read answered ${outcome}`);
      return false;
    },
    /** A transport is up: the settle window may start (at the later of this and the pod's read). Again = nothing. */
    connected() {
      transportUp = true;
      startWindow();
    },
    /** A catch-up answered this lane of this circle in full: statements by this author there now chain from the real head. */
    answerCircle(circleId, lane) {
      if (!on || typeof circleId !== 'string' || !circleId || typeof lane !== 'string' || !lane) return false;
      const set = answered.get(circleId) ?? new Set();
      if (set.has(lane)) return false;
      set.add(lane);
      answered.set(circleId, set);
      logger.info?.(`[restore-hold] ${circleId.slice(0, 12)}: the ${lane} lane answered`);
      tell(answerListeners, { circleId, lane });
      return true;
    },
    /** One more way the hold lifts everywhere (an explicit choice, later): named, so the log says which. */
    lift,
    /**
     * The person says they were the only one in this circle: every lane of it is free from now, by name in the log. The
     * caller has checked that the circle was proposed and is still held. Answers whether this changed anything.
     */
    answerAlone(circleId) {
      if (!on || typeof circleId !== 'string' || !circleId || aloneHere.has(circleId)) return false;
      aloneHere.add(circleId);
      logger.info?.(`[restore-hold] ${circleId.slice(0, 12)}: lifted by the person: they were the only one in it`);
      try { onAlone?.(circleId); } catch { /* lifted for this start at least */ }
      tell(answerListeners, { circleId, alone: true });
      return true;
    },
    /**
     * Whether a statement may be chained as this device's self in `lane` of `circleId` now. `founding`: the statement
     * is the circle's creation; when it passes, the circle is founded here and no lane of it is held after.
     */
    async mayChain(circleId, lane, { founding = false } = {}) {
      if (!on) return true;
      if (foundedHere.has(circleId)) return true;
      if (aloneHere.has(circleId)) return true;
      if (laneAnswered(circleId, lane)) return true;
      let had;
      try { had = await hadHistory(circleId); } catch { return false; }
      if (had && settling) {
        let others = true;
        try { others = await hasOthers(circleId); } catch { others = true; }
        return others === false;   // free only when nobody else can answer for certain
      }
      if (had) return false;
      if (founding === true && typeof circleId === 'string' && circleId) found(circleId, 'founded here while held');
      return true;
    },
    /**
     * A circle's creation that ANOTHER DEVICE OF THIS PERSON founded and handed to this point to sign. The registry
     * check of `mayChain` cannot judge it: that device's "I am in this circle now" can write the registry row before the
     * creation arrives, and the founding would then be held as if it had history. The caller vouches for the two things
     * that make it a founding: the act came from one of the person's own devices, and this device's own lane holds
     * nothing for the circle. From then on it is founded here, like a founding of this device's own.
     */
    foundedBySibling(circleId) {
      if (!on || typeof circleId !== 'string' || !circleId) return;
      found(circleId, 'founded by a sibling device while held');
    },
    /** The circles of `circleIds` where any of `lanes` is held now. */
    async heldOf(circleIds, lanes) {
      if (!on) return [];
      const out = [];
      for (const c of circleIds ?? []) {
        for (const lane of lanes ?? []) {
          if (!(await this.mayChain(c, lane))) { out.push(c); break; }
        }
      }
      return out;
    },
    /** Those of `lanes` held in this circle now: one answered while this looked is not among them. */
    async heldLanes(circleId, lanes) {
      const may = await Promise.all((lanes ?? []).map((lane) => this.mayChain(circleId, lane)));
      return on ? lanes.filter((lane, i) => !may[i] && !laneAnswered(circleId, lane)) : [];
    },
    /** Resolves true when the hold lifts everywhere, false after `ms` (never rejects). */
    whenLifted(ms = 0) {
      if (!on) return Promise.resolve(true);
      return new Promise((resolve) => {
        waiters.push(resolve);
        if (ms > 0) {
          const t = setTimeout(() => { waiters = waiters.filter((w) => w !== resolve); resolve(false); }, ms);
          t?.unref?.();
        }
      });
    },
    /**
     * Resolves to the circles of `circleIds` still held in any of `lanes` once none is, or after `ms` (never rejects):
     * a held act waits here for the answers it asked for.
     */
    async whenAnswered(circleIds, lanes, ms = 0) {
      const left = async () => this.heldOf(circleIds, lanes);
      if (!(ms > 0)) return left();
      // listening BEFORE the first look: an answer that lands while it looks is not missed until the window ends
      return new Promise((resolve) => {
        let settled = false;
        let still = [];
        const finish = (v) => { if (settled) return; settled = true; off(); clearTimeout(t); resolve(v); };
        const look = async () => { still = await left(); if (!still.length) finish(still); };
        const off = this.onAnswer(() => look().catch(() => {}));
        const t = setTimeout(() => { left().then(finish, () => finish(still)); }, ms);
        t?.unref?.();
        look().catch(() => {});
      });
    },
    /**
     * Ask for what is still held and wait for it as `whenAnswered` does; halfway, what is held then is asked once more:
     * one question lost on its way (or refused because it overtook the announcement it follows) must not fail the act.
     * @param {(circleId: string, lanes: string[]) => void} ask   never waits
     */
    async askUntilAnswered(circleIds, lanes, ms, ask) {
      const askHeld = async () => { for (const c of await this.heldOf(circleIds, lanes)) ask(c, lanes); };
      await askHeld();
      const again = setTimeout(() => { askHeld().catch(() => {}); }, Math.floor(ms / 2));
      try { return await this.whenAnswered(circleIds, lanes, ms); } finally { clearTimeout(again); }
    },
    /** Called with the reason when the hold lifts everywhere (the mark is written there). */
    onLift(cb) { liftListeners.add(cb); return () => liftListeners.delete(cb); },
    /** Called on every answer that may free something (`{circleId, lane}` or `{all: true}`): what was held is tried again. */
    onAnswer(cb) { answerListeners.add(cb); return () => answerListeners.delete(cb); },
    status() {
      return { held: on, answer: lastAnswer, liftedBy, founded: [...foundedHere], alone: [...aloneHere], answered: Object.fromEntries([...answered].map(([c, s]) => [c, [...s]])) };
    },
  };
}
