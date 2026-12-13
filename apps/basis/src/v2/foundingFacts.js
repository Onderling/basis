/**
 * THE FACTS OF A CIRCLE'S CREATION, on this device (core foundingId.js): the id is made from the founder's member key,
 * their founding commitment, their first person key and a nonce, and the founder's commitment is made from that nonce
 * (the id is made from the commitment, so it cannot be made from the id).
 *
 * Every device of the founder reads its founding nonce where it is said: the creation on the circle's lane, signed in
 * the founder's pair, the one whose facts give the id (a second creation cannot). Until the creation lands here the mint
 * holds it, and a founder restored alone holds the facts the recovery file kept, to say the same creation again. A circle
 * this self joined has no nonce, and its commitment is made from the id as before.
 */
import { verifyJoinPair, signJoinPair, foundingGivesId, circleIdOfFounding, newFoundingNonce, ceremonyCommitment } from '@onderling/core';

/**
 * @param {object} a
 * @param {(circleId: string) => Array<object>} a.landed   the lane's statements as they landed, authors as member refs
 *                                                          (the agent's `membershipRead.landed`; [] before it exists)
 */
export function createFoundingFacts({ landed } = {}) {
  const held = new Map();   // circleId → { founder, nonce, personKey }: minted here, or kept (the recovery file, the bot's vault)
  const read = new Map();   // circleId|founder → nonce, once read off the lane (the facts never change)

  /** The creation's nonce where `founder` founded `circleId`, else null. */
  const nonceOf = (circleId, founder) => {
    if (typeof circleId !== 'string' || !circleId || typeof founder !== 'string' || !founder) return null;
    const h = held.get(circleId);
    if (h?.founder === founder) return h.nonce;
    const memo = `${circleId}|${founder}`;
    if (read.has(memo)) return read.get(memo);
    let bodies = [];
    try { bodies = (typeof landed === 'function' ? landed(circleId) : null) ?? []; } catch { bodies = []; }
    for (const b of bodies) {
      if (b?.kind !== 'create' || b.author !== founder) continue;
      const pair = verifyJoinPair(b.payload?.joinPair, { circleId, memberWebid: founder });
      if (typeof pair?.nonce !== 'string') continue;
      if (!foundingGivesId(circleId, { founder, commitment: pair.commitment, personKey: pair.personKey, nonce: pair.nonce })) continue;
      read.set(memo, pair.nonce);
      return pair.nonce;
    }
    return null;
  };

  /**
   * Mint a circle's id for the self that will found it, and hold its nonce until the creation says it.
   * @param {{founder: string|null, authority: string|null, personKey: {version: number, pubKey: string}|null, prefix?: string}} f
   * @returns {{ok: true, circleId: string}|{ok: false, reason: string}}
   */
  const mint = ({ founder, authority, personKey, prefix = '' } = {}) => {
    if (!founder || !authority || !personKey) return { ok: false, reason: !authority ? 'no-authority' : (!founder ? 'no-founder' : 'no-person-key') };
    const nonce = newFoundingNonce();
    const circleId = circleIdOfFounding({ founder, commitment: ceremonyCommitment(authority, { nonce }), personKey, nonce }, { prefix });
    held.set(circleId, { founder, nonce, personKey });
    return { ok: true, circleId };
  };

  /**
   * The pair a founder RESTORED ALONE says its creation again with: the facts the recovery file kept (`foundingsOf`), so
   * it gives the same id. The person key held now may be a later version, and a fresh nonce would make another id.
   * Null when the file kept none for this founder (the caller says what it can).
   * @param {object} a
   * @param {string} a.circleId · @param {string} a.from  the self saying it
   * @param {{founder: string, nonce: string, personKey: object}|null} a.kept   the file's facts for this circle
   * @param {object} a.identity   the self's member key (it signs the pair)
   * @param {(circleId: string) => string|null} a.commitmentFor   the self's commitment, read after the nonce is held
   */
  const keptPair = ({ circleId, from, kept, identity, commitmentFor }) => {
    if (!kept || kept.founder !== from || !identity) return null;
    held.set(circleId, { founder: from, nonce: kept.nonce, personKey: kept.personKey });
    return signJoinPair(identity, { circleId, commitment: commitmentFor(circleId), personKey: kept.personKey, nonce: kept.nonce });
  };

  /**
   * Hold again a nonce this device minted at an earlier start and kept itself (the household bot's circle, minted at its
   * first boot and founded at its first invite), so the creation says it. Only when the kept facts give the id.
   * @param {{circleId: string, founder: string, nonce: string, personKey: {version: number, pubKey: string}, authority: string}} k
   * @returns {boolean}  held
   */
  const holdKept = ({ circleId, founder, nonce, personKey, authority } = {}) => {
    if (typeof circleId !== 'string' || typeof nonce !== 'string' || !founder || !authority || !personKey) return false;
    if (!foundingGivesId(circleId, { founder, commitment: ceremonyCommitment(authority, { nonce }), personKey, nonce })) return false;
    held.set(circleId, { founder, nonce, personKey });
    return true;
  };

  /**
   * The person key a HELD founding was minted with, else null: the creation's pair says that one, never the key held
   * now, which may have moved on since the mint (the facts must still give the id).
   */
  const heldPersonKeyOf = (circleId, founder) => { const h = held.get(circleId); return h?.founder === founder ? (h.personKey ?? null) : null; };

  return { nonceOf, mint, keptPair, holdKept, heldPersonKeyOf };
}

/**
 * A NEW CIRCLE'S ID IS MINTED IN THE ACT THAT FOUNDS IT (the agent's createGroupV2 seam): given no id, the create mints
 * one for the persona it is handed (`personaId`; `idPrefix: 'pair-'` for a pair circle), binds that persona first, so the
 * founding statements, the address and the circle's "me" are the persona's from the first byte (on `relayUrl`, when
 * given, the persona dials it), and gives the circle
 * back to the default when the create fails (`undo`). No mint between two calls: only a circle that exists has an id.
 * An id the caller gives is taken as it is (the persona is still bound to it).
 * @param {object} args   createGroupV2's args
 * @param {{mint: Function, bind: Function}} d   the agent's `mintCircleId({personaId, prefix})` and `bindCirclePersona`
 * @returns {Promise<{args: object, undo: () => Promise<void>}|{error: string}>}
 */
export async function mintAtCreate(args, { mint, bind }) {
  const { personaId = null, idPrefix = '', relayUrl = null, ...rest } = args ?? {};
  const pid = typeof personaId === 'string' && personaId && personaId !== 'default' ? personaId : null;
  let circleId = typeof rest.groupId === 'string' && rest.groupId ? rest.groupId : null;
  if (!circleId) {
    const m = mint({ personaId: pid, prefix: typeof idPrefix === 'string' ? idPrefix : '' });
    if (!m?.ok) return { error: `circle-id-not-minted: ${m?.reason ?? 'unknown'}` };
    circleId = m.circleId;
  }
  if (!pid) return { args: { ...rest, groupId: circleId }, undo: async () => {} };
  // a persona founds AS itself whether the id was minted here or given: bound before anything is said
  const b = await bind({ circleId, personaId: pid, relayUrl }).catch((err) => ({ ok: false, reason: err?.message ?? 'bind-failed' }));
  if (!b?.ok) return { error: `persona-not-bound: ${b?.reason ?? 'unknown'}` };
  return { args: { ...rest, groupId: circleId }, undo: async () => { await bind({ circleId, personaId: null }).catch(() => {}); } };
}
