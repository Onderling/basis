/**
 * A PAIR STAYS A PAIR after the join too (Frits 2026-12-27: "keep a pair a pair"). The join (`pairRoster.onInvite`)
 * and the admit (`groupRedeem`, pair-full) refuse a third person; a co-member's modified app can still write one onto
 * the roster. So an honest member that sees the roster of a pair circle it holds name two people besides its own
 * selves leaves it: what is said there would otherwise reach the third. Called on every membership move, from the
 * one reaction the lane table builds for every shell (`membershipLanded`).
 */
import { isPairCircleId, pairOthersCount } from './pairCircleId.js';

const leaving = new WeakMap();   // agent → the pair circles a leave is running for (a burst of moves leaves once)

/**
 * @param {{ callSkill: Function, ownAddresses?: Function }} agent
 * @param {string} circleId
 * @returns {Promise<'left'|null>}  null: not a pair circle, not held, only the two of us, unreadable, or no row of mine on it
 */
export async function leavePairPastTwo(agent, circleId, { logger = console } = {}) {
  if (!isPairCircleId(circleId) || typeof agent?.callSkill !== 'function') return null;
  const running = leaving.get(agent) ?? new Set();
  leaving.set(agent, running);
  if (running.has(circleId)) return null;
  running.add(circleId);
  try {
    let held = [], rows = null, own = [];
    try { held = ((await agent.callSkill('pinboard', 'listMyCircles', {}))?.circles ?? []).map((c) => (typeof c === 'string' ? c : (c?.groupId ?? c?.id))); } catch { return null; }
    if (!held.includes(circleId)) return null;
    try { rows = (await agent.callSkill('pinboard', 'listGroupMembers', { groupId: circleId }))?.members ?? null; } catch { return null; }
    try { own = typeof agent.ownAddresses === 'function' ? [...((await agent.ownAddresses()) ?? [])] : []; } catch { own = []; }
    if (!rows) return null;
    // ONLY WHEN I CAN PLACE MYSELF ON IT: own addresses that cannot be read (or lack the self this roster names) would
    // count my own row as an other, and an honest pair would be left. No row of mine found = no verdict
    const others = pairOthersCount(rows, own);
    if (others === pairOthersCount(rows, []) || others < 2) return null;
    logger?.warn?.(`[pair-roster] ${circleId.slice(0, 12)}… now names a third person: leaving it`);
    try { await agent.callSkill('pinboard', 'leaveGroup', { groupId: circleId, confirm: true }); } catch (err) { logger?.warn?.(`[pair-roster] could not leave: ${err?.message ?? err}`); return null; }
    return 'left';
  } finally { running.delete(circleId); }
}
