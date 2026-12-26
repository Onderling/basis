/**
 * EVERY WRITE TO A SEALED CIRCLE'S BOARD IS SEALED OR REFUSED, WHICHEVER DOOR IT CAME THROUGH.
 *
 * Each shell has one call into its agent. This wraps it, so a typed post, the assistant's, the "+", the admin's
 * announcement and a door added later all seal by the circle the write names. The board's own screen seals before it
 * calls (`scopePinboardCallSkill`); its writes are marked and pass untouched.
 *
 * What is read back through it (a typed "/feed", "/mine") is opened the same way, so a person reads words and not the
 * sealed form. What a model may be shown of a list is decided after this, by its route (`routeAsksFirst`).
 *
 * A shell that cannot seal (the box) gives no `strategyFor`: a write into a sealed circle is refused there.
 */
import { isSealed } from '@onderling/pod-client/sealing';
import { scopePinboardCallSkill, scopedWriteFailureKey, SCOPED_WRITE_OPS, SCOPED_LIST_OPS, isSealedBoardWrite, openItemText } from './circlePinboardScope.js';
import { sealedAnswer } from './circlePodProducer.js';
import { SEALED_KEY_NOT_READY } from './keyEventStore.js';

const REFUSALS = new Set([SEALED_KEY_NOT_READY, 'media-gateway-unavailable']);

/** The circle a board write names, by any of the keys the doors use; null when it names none. */
function circleOfWrite(args) {
  return args?.groupId || args?.circleId || args?.targets?.find?.((x) => x?.kind === 'group')?.groupId || null;
}

const circleOfItem = (it) => it?.groupId || it?.source?.groupId || it?.source?.targets?.find?.((x) => x?.kind === 'group')?.groupId || null;

/** A post that arrived, opened with its circle's key before it is matched: `(circleId, post) => post`. */
export function boardPostOpener({ policyOf, strategyFor }) {
  return async (circleId, post) => (await openItems([{ ...post, groupId: circleId }], { policyOf, strategyFor }))[0];
}

/** A list's items with their words opened, each by its own circle's key; one this device cannot open stays as it is. A
 *  key is asked for only when an item is sealed: building one reads lists through this same call. */
async function openItems(items, { policyOf, strategyFor }) {
  const byCircle = new Map();
  for (const id of new Set(items.filter((it) => isSealed(it?.text)).map(circleOfItem).filter(Boolean))) {
    try {
      const policy = await policyOf(id);
      if (sealedAnswer(policy)) byCircle.set(id, await strategyFor(id, policy));
    } catch { /* no key now: its items stay sealed */ }
  }
  return items.map((it) => { const s = byCircle.get(circleOfItem(it)); return s ? openItemText(it, s) : it; });
}

/**
 * @param {(appOrigin: string, opId: string, args?: object, ctx?: object) => Promise<any>} callSkill  the shell's agent call
 * @param {object} o
 * @param {(circleId: string) => Promise<object|null>} o.policyOf        the circle's policy as this device holds it now
 * @param {(circleId: string, policy: object) => Promise<{seal: Function}|null>} [o.strategyFor]
 * @param {(circleId: string, policy: object) => Promise<object|null>} [o.mediaFor]  the circle's sealed media, for a picture
 * @param {(key: string) => string} [o.t]  the words of a refusal
 * @returns {typeof callSkill}
 */
export function sealBoardWrites(callSkill, { policyOf, strategyFor = null, mediaFor = null, t = (k) => k } = {}) {
  if (typeof callSkill !== 'function') return callSkill;
  if (typeof policyOf !== 'function') throw new TypeError('sealBoardWrites: policyOf(circleId) required');
  return async (appOrigin, opId, args, ctx) => {
    const straight = () => (ctx === undefined ? callSkill(appOrigin, opId, args) : callSkill(appOrigin, opId, args, ctx));
    if (appOrigin === 'pinboard' && SCOPED_LIST_OPS.has(opId) && strategyFor) {
      const res = await straight();
      return Array.isArray(res?.items) ? { ...res, items: await openItems(res.items, { policyOf, strategyFor }) } : res;
    }
    const circleId = appOrigin === 'pinboard' && SCOPED_WRITE_OPS.has(opId) && !isSealedBoardWrite(args) ? circleOfWrite(args) : null;
    if (!circleId) return straight();
    let sealedText = null;
    const under = (app, op, a, c) => { sealedText = a?.text; return c === undefined ? callSkill(app, op, a) : callSkill(app, op, a, c); };
    const scoped = scopePinboardCallSkill(
      under, circleId,
      strategyFor ? (policy) => strategyFor(circleId, policy) : null,
      mediaFor ? async () => mediaFor(circleId, await policyOf(circleId)) : null,
      { sealed: sealedAnswer, policyNow: () => policyOf(circleId) },
    );
    let res;
    try { res = await scoped(appOrigin, opId, args, ctx); }
    catch (err) {
      if (!REFUSALS.has(err?.message)) throw err;
      return { ok: false, code: err.message, error: t(scopedWriteFailureKey(err)) };
    }
    // the agent words its answer with the text it was given: the person reads their own words back, not the envelope
    return typeof res?.message === 'string' && sealedText && sealedText !== args?.text
      ? { ...res, message: res.message.split(sealedText).join(args.text) } : res;
  };
}
