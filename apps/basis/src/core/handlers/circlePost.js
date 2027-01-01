import { notifyIfResonant, judgeDropSilentlyOf } from './driverMatchNotify.js';
import { matchModesOf } from '../../v2/matchSteering.js';
import { matchJudgeFor } from '../../v2/matchJudge.js';
import { translatorOr } from '../../locales/translatorOr.js';

/**
 * A circle post from another member that arrived on this device for the first time. The post itself is already in the
 * circle's store (the lane put it there, verified against the roster), and its arrival is already on the device log:
 * the landing entry the items rail writes for every fresh row (`itemLanding.js`), which is what makes it news. This
 * runs the on-device driver match only, so a post that resonates with this self's drivers says why. (It used to log a
 * second, plain notification per post: two rows for one arrival, one of them carrying the circle's id and the wire
 * text.)
 *
 * @param {object} args
 * @param {(appOrigin: string, opId: string, args: object) => Promise<*>} args.callSkill
 * @param {(event: object) => void}                                        [args.publishEvent]
 * @param {() => Promise<Record<string,object>>} [args.getDrivers]  loads the user's drivers (for match→notify); defaults to getProfileDrivers on the default persona
 * @param {string} [args.personaId='default']  the persona whose drivers match a post outside any known circle
 * @param {(circleId: string) => string} [args.profileIdOf]  the self this device is in a circle (a persona's circle is
 *   the persona's) — a post resonates with THAT self's drivers; absent = `personaId` throughout
 * @param {(circleId: string, post: object) => Promise<object>} [args.openPost]  opens a sealed post (`boardPostOpener`): its words
 *   and its labels are what the driver match reads, and what the notification says
 * @param {Function} [args.t]  the shell's translator: the notification is stored worded, in the person's language
 * @param {() => Promise<{llm: object|null, route: object}>} [args.ownModel]  the person's own model and its route
 *   (`ownMatchModel` over their saved setting): the match judge, under the rules of `matchJudge.js`; absent = no judge
 * @param {(circleId: string) => Promise<object|null>} [args.circlePolicyOf]  the circle's policy as this device holds
 *   it: a circle set to "no model" is never judged
 * @param {{info?, warn?, error?}}                                         [args.logger]
 * @returns {(fromAddr: string, envelope: object) => Promise<void>}
 */
export function makeHandleCirclePost({
  callSkill, publishEvent, getDrivers, personaId = 'default', profileIdOf = null, getMatchDeclines = null, openPost = null, ownModel = null, circlePolicyOf = null, t, logger = console,
} = {}) {
  if (typeof callSkill !== 'function') throw new Error('makeHandleCirclePost: callSkill required');
  // Drivers #5 — load MY private drivers on-device to match incoming posts (default: the default persona).
  // …of the self this device is in the post's circle (the device acts as that circle's self)
  const selfFor = (groupId) => (groupId && typeof profileIdOf === 'function' ? (profileIdOf(groupId) ?? personaId) : personaId);
  const loadDrivers = typeof getDrivers === 'function'
    ? getDrivers
    : async (groupId) => (await callSkill('agents', 'getProfileDrivers', { id: selfFor(groupId) }))?.drivers ?? {};

  return async function handleCirclePost(fromAddr, envelope) {
    const { groupId, fromPubKey, payload: arrived } = envelope ?? {};
    let payload = arrived;
    logger.info?.('[peer] circle-post received: groupId=' + groupId
      + ' from=' + String(fromAddr).slice(0, 16) + '… requestId=' + payload?.requestId);
    if (!payload?.requestId) {
      logger.warn?.('[peer] circle-post missing payload.requestId');
      return;
    }
    // the post is already in the circle's store, and its landing on the device log (the news)
    const result = { itemId: payload.requestId };

    // Drivers #5 — does this post resonate with MY private drivers? Match on-device (the drivers never
    // leave this device) and, on an explainable match, fire a SEPARATE resonance nudge. Best-effort:
    // the signature is the post's driverSignature if it carries one, else its text/tags (fallback), so
    // this already works on the existing feed. The user reaching out is their follow-up (existing channel).
    try {
      if (typeof openPost === 'function' && groupId) payload = await openPost(groupId, arrived);
      // that self's own model may judge what shares no label, only where the rules let it (`matchJudge.js`)
      const { judge, modelConsent, capToldOnce, cap } = await matchJudgeFor({ callSkill, personaId: selfFor(groupId), circleId: groupId ?? null, ownModel, circlePolicyOf });
      await notifyIfResonant({
        judge, modelConsent,
        item: { ...payload, id: result?.itemId ?? payload.requestId, title: payload.text },
        getDrivers: () => loadDrivers(groupId),
        // that self's "use for matching" choice per driver in THIS circle: off is not compared, quiet never notifies
        getMatchModes: () => matchModesOf({ callSkill, personaId: selfFor(groupId), circleId: groupId ?? null }),
        // this device's "not for me" list (the shell's sealed store): a label the person stopped does not notify
        getDeclines: getMatchDeclines,
        // a model's answer this device could not use is told, unless the person chose to drop such answers silently
        dropSilently: judgeDropSilentlyOf(callSkill),
        t,
        notify: (p) => publishEvent?.({
          app: 'pinboard', type: 'notification', actor: payload.from ?? fromAddr,
          payload: {
            message: p.message,
            driverMatch: true,
            topReason: p.topReason,
            ...(payload.requestId ? { postId: payload.requestId } : {}),
            ...(groupId           ? { groupId }                   : {}),
          },
        }),
      });
      // the person's daily cap stopped the model on this post: they hear it once that day, in the news
      if (await capToldOnce()) {
        publishEvent?.({
          app: 'pinboard', type: 'notification', actor: payload.from ?? fromAddr,
          payload: { message: translatorOr(t, 'circlePost.js')('circle.match.judge_capped', { count: cap }), judgeCapped: true, ...(groupId ? { groupId } : {}) },
        });
      }
    } catch (err) { logger.warn?.('[peer] driver match→notify skipped', err); }
  };
}
