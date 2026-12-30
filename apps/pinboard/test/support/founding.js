/**
 * A REAL FOUNDING for a test that makes or writes a circle's creation itself (core foundingId.js): a member key, the
 * facts of the creation, the id they give, and the pair the founder signs saying them. A creation whose payload carries
 * that pair founds the circle; one that does not (a second creation, a member's own, a chosen id) founds nothing. Never
 * a switch that turns the check off: a test of the roster reads the same check the app does.
 */
import { AgentIdentity, signJoinPair, newFoundingNonce, circleIdOfFounding } from '@onderling/core';
import { VaultMemory } from '@onderling/vault';

/**
 * One founding.
 * @param {object} [a]
 * @param {object} [a.identity]   the founder's member key (a new one when absent)
 * @param {string} [a.prefix]     before the id (`pair-`, `house-`)
 * @returns {Promise<{circleId: string, founder: string, identity: object, joinPair: object, facts: object}>}
 */
export async function foundCircle({ identity = null, prefix = '' } = {}) {
  const id = identity ?? await AgentIdentity.generate(new VaultMemory());
  const nonce = newFoundingNonce();
  const facts = { founder: id.pubKey, commitment: `founding-commitment-${nonce.slice(0, 8)}`, personKey: { version: 1, pubKey: `person-key-${nonce.slice(0, 8)}` }, nonce };
  const circleId = circleIdOfFounding(facts, { prefix });
  const joinPair = signJoinPair(id, { circleId, commitment: facts.commitment, personKey: facts.personKey, nonce });
  return { circleId, founder: id.pubKey, identity: id, joinPair, facts };
}

/**
 * A founder who makes circles through pinboard's own create: its member key is its ref (`webid`), every id it is
 * to found is minted first (`mint`), and `joinPairFor` (the agent option a create reads) says that founding's pair.
 * @returns {Promise<{identity: object, webid: string, mint: (prefix?: string) => Promise<string>, joinPairFor: (circleId: string) => object|null}>}
 */
export async function founder() {
  const identity = await AgentIdentity.generate(new VaultMemory());
  const pairs = new Map();
  const mint = async (prefix = '') => {
    const f = await foundCircle({ identity, prefix });
    pairs.set(f.circleId, f.joinPair);
    return f.circleId;
  };
  return { identity, webid: identity.pubKey, mint, joinPairFor: (circleId) => pairs.get(circleId) ?? null };
}
