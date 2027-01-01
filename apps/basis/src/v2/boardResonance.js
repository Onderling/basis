/**
 * THE BOARD'S MATCH LINES: which noticeboard posts fit something of the self this device is in the circle, and why,
 * on the device only. One composition for every shell that paints a board (web, phone); the box paints none.
 *
 * It reads that self's drivers, their "use for matching" choice in this circle and this device's "not for me" list,
 * as the arriving post does (`circlePost.js`), and the same judge: the person's own model where its rules let it
 * (`matchJudgeFor`). A verdict is kept in memory, so a paint asks nothing the arrival or an earlier paint already asked.
 * Past the person's daily cap the board matches on shared labels, and says so once that day.
 */
import { annotateResonantPosts, judgeDropSilentlyOf } from '../core/handlers/driverMatchNotify.js';
import { matchModesOf } from './matchSteering.js';
import { matchJudgeFor } from './matchJudge.js';
import { translatorOr } from '../locales/translatorOr.js';

/**
 * @param {object} a
 * @param {Array<object>} a.posts  the board's rows
 * @param {Function} a.callSkill
 * @param {string} a.personaId  the self this device is in the circle
 * @param {string} a.circleId
 * @param {() => Promise<object>} [a.getDeclines]  this device's "not for me" list
 * @param {Function} [a.t]
 * @param {() => Promise<{llm: object|null, route: object}>} [a.ownModel]  the person's own model (`ownModelIn`)
 * @param {(circleId: string) => Promise<object|null>} [a.circlePolicyOf]  the circle's policy as this device holds it
 * @returns {Promise<Array<object>>}  the rows, a matched one carrying `resonance`
 */
export async function boardResonance({ posts, callSkill, personaId, circleId, getDeclines, ownModel, circlePolicyOf, t } = {}) {
  const { judge, modelConsent, capToldOnce, cap } = await matchJudgeFor({ callSkill, personaId, circleId, ownModel, circlePolicyOf });
  const rows = await annotateResonantPosts({
    judge, modelConsent,
    posts,
    getDrivers: async () => (await callSkill('agents', 'getProfileDrivers', { id: personaId }))?.drivers ?? {},
    getMatchModes: () => matchModesOf({ callSkill, personaId, circleId }),
    getDeclines,
    dropSilently: judgeDropSilentlyOf(callSkill),
    t,
  });
  // the person's daily cap stopped the model on this board: said once that day, under the top post
  if (rows.length && await capToldOnce()) {
    const line = translatorOr(t, 'boardResonance.js')('circle.match.judge_capped', { count: cap });
    return [{ ...rows[0], judgeNote: rows[0].judgeNote ? `${rows[0].judgeNote}\n${line}` : line }, ...rows.slice(1)];
  }
  return rows;
}
