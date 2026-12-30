/**
 * A REAL JOINER for a test of the admitting door: a member key, and what that member brings to a circle, signed by it
 * (core joinPair.js). The door refuses a join without it, and a test never switches that check off.
 */
import { AgentIdentity, signJoinPair } from '@onderling/core';

const memoryVault = () => {
  const m = new Map();
  return { get: async (k) => m.get(k) ?? null, set: async (k, v) => { m.set(k, v); }, has: async (k) => m.has(k), delete: async (k) => { m.delete(k); } };
};

/** @returns {Promise<{webid: string, brings: (circleId: string) => {requesterWebid: string, joinPair: object}}>} */
export async function joiner() {
  const id = await AgentIdentity.generate(memoryVault());
  const name = id.pubKey.slice(0, 8);
  return {
    webid: id.pubKey,
    brings: (circleId) => ({ requesterWebid: id.pubKey, joinPair: signJoinPair(id, { circleId, commitment: `commitment-${name}`, personKey: { version: 1, pubKey: `person-key-${name}` } }) }),
  };
}
