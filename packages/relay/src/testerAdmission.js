/**
 * THE TESTER CODE: who a relay admits, when its operator hands out one shared code.
 *
 * A relay with no code set is open, as it always was: any proven address registers. An operator who sets one makes it
 * a small, known group's relay for a while (the alpha's testers): an address registers only when its `register` frame
 * carries the code, and the code admits at most so many addresses in all, each with a day's message allowance. The
 * code is the same for every tester, so it links nobody: what the relay learns is one bit per address (came with the
 * code, or not), never a circle or a person. An operator may also let an address without the code in, on small caps.
 *
 * Checked at `register`, beside the serving policy; the answer rides the challenge to `register-proof` and BINDS there,
 * per proven address, so a frame for an address nobody proved admits nothing. The code is compared in constant time,
 * never logged and never stored; the admitted addresses are kept in memory (a restart lets the count start again).
 */
import { createHash, timingSafeEqual } from 'node:crypto';

/** The refusals a `register` frame can meet here (the frame is refused, the socket kept). */
export const ADMISSION_REFUSALS = Object.freeze({
  needsCode: 'NEEDS_CODE',   // a code is set, the frame carries none, and the relay admits nobody without it
  badCode: 'BAD_CODE',       // the frame carries a code, and it is not this relay's
  codeFull: 'CODE_FULL',     // the code has admitted as many addresses as the operator allows
});

/** The two ways an address is in: with the code, or on the small caps without it. */
export const ADMISSION_CLASS = Object.freeze({ tester: 'tester', small: 'small' });

/** The shortest code an operator may set: a few characters would be guessed. */
export const MIN_CODE_LENGTH = 12;

const DAY_MS = 24 * 60 * 60 * 1000;
const digest = (s) => createHash('sha256').update(String(s)).digest();

/**
 * @param {object} a
 * @param {string|null} a.code  the shared code; null/empty → no admission at all (the relay is open), returns null
 * @param {number} a.maxAddresses  how many distinct addresses the code admits in all
 * @param {number|null} a.sendsPerDay  messages a day from an address admitted with the code (null = uncapped)
 * @param {'refuse'|'small'} [a.withoutCode='refuse']  what an address without the code meets
 * @param {number|null} [a.smallSendsPerDay]  messages a day from an address admitted without the code
 * @param {number|null} [a.smallQueueBytes]  bytes the relay holds for an address admitted without the code
 * @param {number} [a.smallAddresses]  how many addresses the small caps admit in all (a new key is free, so without a
 *   bound the relay's memory would be the stranger's to fill); then `NEEDS_CODE`
 * @param {() => number} [a.now]
 * @returns {null | {check: Function, admit: Function, classOf: Function, countSend: Function, queueBytesFor: Function, admitted: () => number}}
 */
export function createTesterAdmission({ code, maxAddresses, sendsPerDay, withoutCode = 'refuse', smallSendsPerDay = null, smallQueueBytes = null, smallAddresses = maxAddresses, now = Date.now }) {
  if (typeof code !== 'string' || !code) return null;
  if (code.length < MIN_CODE_LENGTH) throw new TypeError(`the relay's tester code is shorter than ${MIN_CODE_LENGTH} characters`);
  if (withoutCode !== 'refuse' && withoutCode !== 'small') throw new TypeError(`without a code the relay can 'refuse' or admit on 'small' caps, not "${withoutCode}"`);
  const want = digest(code);
  const classes = new Map();   // address → ADMISSION_CLASS
  let testers = 0;
  let smalls = 0;
  const day = new Map();       // address → { start, count }
  let swept = now();
  // a day's counts older than a day are dropped, at most once an hour (an address that stopped sending leaves no entry)
  const sweep = (t) => { if (t - swept < DAY_MS / 24) return; swept = t; for (const [a, d] of day) if (t - d.start >= DAY_MS) day.delete(a); };

  const matches = (given) => typeof given === 'string' && given !== '' && timingSafeEqual(digest(given), want);

  return {
    /**
     * May this address register, with what it presented? Read-only: nothing is admitted until `admit`, at the proof.
     * @param {string} address @param {unknown} presented  the frame's `code`
     * @returns {{ok: true, cls: string} | {ok: false, refusal: string}}
     */
    check(address, presented) {
      const had = classes.get(address);
      if (presented == null || presented === '') {
        if (had) return { ok: true, cls: had };   // a reconnect of an address already in
        if (withoutCode !== 'small' || smalls >= smallAddresses) return { ok: false, refusal: ADMISSION_REFUSALS.needsCode };
        return { ok: true, cls: ADMISSION_CLASS.small };
      }
      if (!matches(presented)) return { ok: false, refusal: ADMISSION_REFUSALS.badCode };
      if (had === ADMISSION_CLASS.tester) return { ok: true, cls: had };   // counted once, however often it reconnects
      if (testers >= maxAddresses) return { ok: false, refusal: ADMISSION_REFUSALS.codeFull };
      return { ok: true, cls: ADMISSION_CLASS.tester };
    },
    /** The address proved itself: it is in, in the class its register was given (the count rechecked here). */
    admit(address, cls) {
      if (classes.get(address) === ADMISSION_CLASS.tester) return true;
      if (cls === ADMISSION_CLASS.tester) {
        if (testers >= maxAddresses) return false;
        testers += 1;
        // an address that came in small and now brings the code moves up: its small place is free again
        if (classes.get(address) === ADMISSION_CLASS.small) smalls -= 1;
      } else if (cls === ADMISSION_CLASS.small && classes.get(address) !== ADMISSION_CLASS.small) {
        if (smalls >= smallAddresses) return false;
        smalls += 1;
      }
      classes.set(address, cls);
      return true;
    },
    classOf: (address) => classes.get(address) ?? null,
    /** One message sent from this address: false when its day's allowance is spent (nothing counted then). */
    countSend(address) { return this.countSends(address, 1); },
    /** `n` messages at once (a multi-request, one per target): all of them, or none when they do not fit. */
    countSends(address, n) {
      const cls = classes.get(address);
      const cap = cls === ADMISSION_CLASS.tester ? sendsPerDay : cls === ADMISSION_CLASS.small ? smallSendsPerDay : null;
      if (cap == null) return true;
      const t = now();
      sweep(t);
      const d = day.get(address);
      const cur = d && t - d.start < DAY_MS ? d : { start: t, count: 0 };
      if (cur.count + n > cap) { day.set(address, cur); return false; }
      cur.count += n;
      day.set(address, cur);
      return true;
    },
    /** The bytes held for this address when it is in on the small caps; null = the relay's usual cap. */
    queueBytesFor: (address) => (classes.get(address) === ADMISSION_CLASS.small ? smallQueueBytes : null),
    admitted: () => testers,
    isAdmitted: (address) => classes.has(address),
    dayEntries: () => day.size,   // for the test of the sweep
  };
}

/**
 * The operator's tester code from the environment, read the same way by both boot doors (`bin/relay.js`,
 * `deploy/relay/entrypoint.mjs`): RELAY_TESTER_CODE (unset = the relay is open, returns null), RELAY_TESTER_ADDRESSES,
 * RELAY_TESTER_MSGS_PER_DAY, RELAY_WITHOUT_CODE (`refuse` · `small`), RELAY_SMALL_MSGS_PER_DAY, RELAY_SMALL_QUEUE_BYTES, RELAY_SMALL_ADDRESSES.
 * A value the operator set that is not valid stops the start (`operatorBytes` / `operatorNumber`), as every relay limit.
 * @param {Record<string, string|undefined>} env
 * @param {{operatorBytes: Function, operatorNumber: Function}} parse
 */
export function testerCodeFromEnv(env, { operatorBytes, operatorNumber }) {
  const code = String(env.RELAY_TESTER_CODE ?? '').trim();
  if (!code) return null;
  if (code.length < MIN_CODE_LENGTH) throw new Error(`RELAY_TESTER_CODE is shorter than ${MIN_CODE_LENGTH} characters: a short code is guessed`);
  const withoutCode = String(env.RELAY_WITHOUT_CODE ?? '').trim() || 'refuse';
  if (withoutCode !== 'refuse' && withoutCode !== 'small') throw new Error(`RELAY_WITHOUT_CODE=${withoutCode} is not "refuse" or "small"`);
  const defined = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
  return {
    code, withoutCode,
    ...defined({
      addresses: operatorNumber(env.RELAY_TESTER_ADDRESSES, 'RELAY_TESTER_ADDRESSES'),
      sendsPerDay: operatorNumber(env.RELAY_TESTER_MSGS_PER_DAY, 'RELAY_TESTER_MSGS_PER_DAY'),
      smallSendsPerDay: operatorNumber(env.RELAY_SMALL_MSGS_PER_DAY, 'RELAY_SMALL_MSGS_PER_DAY'),
      smallQueueBytes: operatorBytes(env.RELAY_SMALL_QUEUE_BYTES, 'RELAY_SMALL_QUEUE_BYTES'),
      smallAddresses: operatorNumber(env.RELAY_SMALL_ADDRESSES, 'RELAY_SMALL_ADDRESSES'),
    }),
  };
}
