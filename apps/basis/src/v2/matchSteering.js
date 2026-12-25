/**
 * "USE FOR MATCHING" — a persona's three-way choice per driver per circle (off · quiet · notify), as this phone reads
 * and writes it. Reading is on the device only: the matcher asks `matchModesOf` what to compare and whether to tell
 * its owner; nothing is sent for it. Writing goes through the waist (`agents:setProfileDisclosure`), like every other
 * per-circle switch of a property.
 *
 * Where the persona chose nothing, the kind's default holds (`onDeviceMatchMode`): what a person offers or looks for
 * notifies, what they care about is quiet.
 */
import { MATCH_MODES, onDeviceMatchMode } from '@onderling/agent-registry';

/**
 * @param {{callSkill: Function, personaId?: string, circleId?: string|null}} a
 * @returns {Promise<(key: string, kind: string) => 'off'|'quiet'|'notify'>}  never throws: a policy that cannot be
 *   read leaves the defaults
 */
export async function matchModesOf({ callSkill, personaId = 'default', circleId = null } = {}) {
  let policy = null;
  try { policy = (await callSkill?.('agents', 'getProfileDisclosure', { id: personaId }))?.disclosure ?? null; } catch { policy = null; }
  return (key, kind) => onDeviceMatchMode(policy, circleId, key, kind);
}

/**
 * Set the choice for one driver in one circle, through the waist.
 * @returns {Promise<{ok: boolean, reason?: string}>}
 */
export async function setMatchMode({ callSkill, personaId = 'default', circleId, key, mode } = {}) {
  if (!MATCH_MODES.includes(mode)) return { ok: false, reason: 'unknown-mode' };
  try {
    const r = await callSkill('agents', 'setProfileDisclosure', { id: personaId, contextId: circleId, key, matchMode: mode });
    return r?.ok === false ? { ok: false, reason: r.reason ?? 'refused' } : { ok: true };
  } catch (e) { return { ok: false, reason: e?.message ?? 'failed' }; }
}
