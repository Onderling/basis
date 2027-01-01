/**
 * THE MATCH JUDGE: a model, the person's own, reads a post that arrived in a circle beside one of the person's own
 * offerings or interests (a hidden one included) and says whether they fit, and why. It runs on the member's own
 * device, for that member only; nothing is sent to the post's author or to the circle, and the author is not told.
 *
 * When it may run (docs/decisions.md, 2026-12-23, "A company's model may judge a match when the person chooses it",
 * rule 5, and the "+" entry's "no model" line):
 *   1. the persona said yes to a model judging its drivers (`modelConsentFor`: its word, else the general persona's,
 *      else whether the person set a model on this device themselves);
 *   2. the person's own route is one nobody outside can read (`routeAsksFirst` false: a model they run, or a
 *      confidential route this app checked). The per-persona widening to any route is not built, so no other route;
 *   3. the circle is not set to "no model" (`llmTool: 'off'`, a circle's default). The per-circle override is not
 *      built, so such a circle's posts are never judged. A circle whose policy has not arrived yet counts as one.
 *   "Where this circle's words may be read" is not built either: every circle counts as closed-routes-only, which
 *   rule 2 already holds to.
 *
 * What the model sees: the post's words, its labels and its side (asks, offers, a topic); the person's own driver's
 * kind, words and labels. Not the author's name, not the circle's name, nothing else of the person. What it says back:
 * `{match, reason}`; a yes needs a reason in words, and an answer that is not one is dropped and told (`judgeVerdict`).
 *
 * How many posts it judges a day is the person's cap (`matchJudgeBudget.js`): past it the judge asks nothing, the
 * matcher keeps what shares a label, and the person is told once that day.
 */
import { modelConsentFor } from '@onderling/agent-registry';
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';
import { routeAsksFirst } from '../assistant/sendCheck.js';
import { ownModelOf, ownRouteOf } from './userLlmRuntime.js';
import { createUserLlmDefaultStore, sealedUserLlmIo } from './userLlmDefault.js';
import { matchJudgeBudgetIn, matchCapFrom, postKeyOf, shortHashOf } from './matchJudgeBudget.js';

const GENERAL = 'default';

/**
 * How many verdicts this device keeps in memory, so the board asks the model once per post and driver, not at every
 * paint, and a post judged on arrival is not judged again when the board shows it. This map is never
 * stored; the daily count keeps the day's verdicts sealed (`matchJudgeBudget.js`), so the cap holds past a restart.
 */
export const MATCH_JUDGE_KEPT_MAX = param({ key: 'match.judge.keptVerdictsMax', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 500 });
const kept = new Map();

/** Forget every kept verdict (a test; a changed model setting is a different key anyway). */
export function forgetMatchVerdicts() { kept.clear(); }

/**
 * Whether the judge may run for a post in this circle, and if not, why (for a test and a log; never shown).
 * @param {{consent: boolean, route: {set?: boolean, kind?: string}|null, circlePolicy: {llmTool?: string, policyPending?: boolean}|null}} a
 * @returns {{ok: true}|{ok: false, why: 'no-consent'|'no-model'|'open-route'|'circle-no-model'}}
 */
export function matchJudgeAllowed({ consent, route, circlePolicy } = {}) {
  if (consent !== true) return { ok: false, why: 'no-consent' };
  if (!route?.set) return { ok: false, why: 'no-model' };
  if (routeAsksFirst(route)) return { ok: false, why: 'open-route' };
  // a policy not read, or not arrived yet, is the default: "no model"
  if (!circlePolicy || circlePolicy.policyPending === true || (circlePolicy.llmTool ?? 'off') === 'off') return { ok: false, why: 'circle-no-model' };
  return { ok: true };
}

/** The instruction. The reason is the model's own sentence, shown to the person as it stands. */
export const MATCH_JUDGE_SYSTEM = [
  'You help one person notice posts in their circle that fit something of their own.',
  'You get a post another member wrote, and one thing of the person: something they offer, look for, or care about.',
  'Say whether the post fits it: an ask meets what the person offers, an offer meets what they look for, a post on a topic meets what they care about.',
  'Answer with JSON only: {"match": true, "reason": "<one short sentence why>"} or {"match": false}.',
  'Write the reason in the language of the person\'s own words, plainly, without a score.',
].join(' ');

const sideWord = { seeks: 'asks for something', offers: 'offers something', topic: 'is about a topic' };

/** What one judging call sends: the post and the person's one driver, nothing more. */
export function matchJudgeRequest({ driver, signature }) {
  const post = { says: String(signature?.text ?? ''), labels: Array.isArray(signature?.tags) ? signature.tags : [], ...(sideWord[signature?.side] ? { side: sideWord[signature.side] } : {}) };
  const mine = { kind: String(driver?.kind ?? 'driver'), says: String(driver?.text ?? ''), labels: Array.isArray(driver?.tags) ? driver.tags : [] };
  return { system: MATCH_JUDGE_SYSTEM, messages: [{ role: 'user', content: JSON.stringify({ post, mine }) }] };
}

/** The first JSON object in a reply, or the reply itself when there is none (the seam then reads it as no verdict). */
function verdictOf(replyText) {
  const s = typeof replyText === 'string' ? replyText : '';
  const at = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (at < 0 || end <= at) return s;
  try { return JSON.parse(s.slice(at, end + 1)); } catch { return s; }
}

/** What a judge past the person's daily cap throws: the matcher then keeps what shares a label (never shown). */
export class MatchJudgeCapReached extends Error {
  constructor() { super('the daily cap of posts the model judges is reached'); this.name = 'MatchJudgeCapReached'; }
}

/**
 * The judge over a model client (`LlmClient.invoke`): `({driver, signature}) => {match, reason?}`. A model that does
 * not answer throws, and the matcher then keeps only what shares a label.
 * @param {{invoke: Function}} llm
 * @param {{route?: object|null, mayAsk?: (signature: object) => Promise<boolean>, stored?: {recall: Function, remember: Function}}} [o]
 *   `mayAsk`: whether the model may be asked about this post now (the daily cap); asked only when no verdict is kept,
 *   so a kept one costs nothing. `stored`: the day's verdicts kept with the count (`recall(questionKey)`,
 *   `remember(questionKey, verdict)`), read when this memory does not hold one (a restart, a reload, evicted)
 */
export function makeMatchJudge(llm, { route = null, mayAsk = null, stored = null } = {}) {
  return async ({ driver, signature }) => {
    const req = matchJudgeRequest({ driver, signature });
    // the same pair on the same route is the same question: answered once (a model that threw is asked again)
    const key = `${route?.kind ?? ''}|${route?.host ?? ''}|${req.messages[0].content}`;
    if (kept.has(key)) return kept.get(key);
    const questionKey = stored ? shortHashOf(key) : null;
    const keepInMemory = (v) => {
      if (kept.size >= MATCH_JUDGE_KEPT_MAX) kept.delete(kept.keys().next().value);
      kept.set(key, v);
      return v;
    };
    if (stored) {
      const earlier = await stored.recall(questionKey);
      if (earlier !== undefined) return keepInMemory(earlier);
    }
    if (typeof mayAsk === 'function' && !(await mayAsk(signature))) throw new MatchJudgeCapReached();
    const verdict = verdictOf((await llm.invoke(req))?.replyText);
    if (stored) await stored.remember(questionKey, verdict);
    return keepInMemory(verdict);
  };
}

/**
 * The person's own model, read from their saved setting in this shell's storage (localStorage, AsyncStorage), for
 * `ownModel`: every shell hands in the same reader.
 * @param {object} storage
 */
export function ownModelIn(storage) {
  return async () => ({ ...ownMatchModel(await createUserLlmDefaultStore(sealedUserLlmIo(storage)).get()), budget: matchJudgeBudgetIn(storage) });
}

/**
 * The person's own model as the judge reads it, from their saved setting: the client, and the route it takes. The
 * deployment's fallback route is not theirs and never counts (`ownModelOf`).
 * @param {object|null} userCfg
 */
export function ownMatchModel(userCfg) {
  return { llm: ownModelOf(userCfg), route: ownRouteOf(userCfg) };
}

/**
 * The judge and the consent for one arrived post, for `notifyIfResonant`: `{judge, modelConsent, capToldOnce}` when
 * every rule above holds, else `{judge: undefined, modelConsent: false}`. `capToldOnce()` is true the first time after
 * the person's daily cap stopped the model (that day, for that persona): the caller says so then. Never throws.
 * @param {object} a
 * @param {Function} a.callSkill
 * @param {string} a.personaId  the self this device is in the post's circle
 * @param {string|null} a.circleId
 * @param {() => Promise<{llm: object|null, route: object, budget?: object}>} [a.ownModel]  the person's own model and
 *   this device's daily count (`ownModelIn`); without a count nothing caps it
 * @param {(circleId: string) => Promise<object|null>} [a.circlePolicyOf]  the circle's policy as this device holds it
 */
export async function matchJudgeFor({ callSkill, personaId = GENERAL, circleId = null, ownModel, circlePolicyOf } = {}) {
  const none = { judge: undefined, modelConsent: false, capToldOnce: async () => false };
  try {
    if (typeof ownModel !== 'function' || !circleId) return none;
    const model = await ownModel();
    if (!model?.llm || typeof model.llm.invoke !== 'function') return none;
    const props = async (id) => (await callSkill?.('agents', 'getProfileProperties', { id }))?.properties ?? null;
    const [own, general] = await Promise.all([props(personaId), personaId === GENERAL ? null : props(GENERAL)]);
    const byId = { [personaId]: own ? { properties: own } : null, ...(personaId === GENERAL ? {} : { [GENERAL]: general ? { properties: general } : null }) };
    const consent = modelConsentFor((x) => byId[x] ?? null, personaId, { defaultProfileId: GENERAL, modelConfigured: true });
    let circlePolicy = null;
    try { circlePolicy = typeof circlePolicyOf === 'function' ? await circlePolicyOf(circleId) : null; } catch { circlePolicy = null; }
    if (!matchJudgeAllowed({ consent, route: model.route, circlePolicy }).ok) return none;
    const budget = model.budget && typeof model.budget.take === 'function' ? model.budget : null;
    if (!budget) return { ...none, judge: makeMatchJudge(model.llm, { route: model.route }), modelConsent: true };
    const cap = await matchCapFrom(callSkill);
    const mayAsk = (signature) => budget.take(personaId, postKeyOf(signature), cap);
    const stored = typeof budget.verdictOf === 'function' && typeof budget.keep === 'function'
      ? { recall: (q) => budget.verdictOf(personaId, q), remember: (q, v) => budget.keep(personaId, q, v) }
      : null;
    const capToldOnce = async () => { try { return await budget.tellOnce(personaId); } catch { return false; } };
    return { judge: makeMatchJudge(model.llm, { route: model.route, mayAsk, stored }), modelConsent: true, capToldOnce, cap };
  } catch { return none; }
}
