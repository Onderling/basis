/**
 * personKeySync — a person's own devices hand each other the CURRENT person key.
 *
 * The person key rotates only in a ceremony (the phrase), which runs on ONE device. The others cannot derive
 * the new version — they never hold the root — so the ceremony hands them the seed: over the one sibling carry
 * (siblingCarry.js), to each surviving proven device address, after the revoked device's addresses were retired
 * in the same ceremony so it is no longer a sibling. The wire is the secure send, which seals every payload to the
 * recipient device's per-circle key; a revoked device holds its own keys, not a survivor's, and cannot open it.
 *
 * THE GATE IS THE ROOT, NOT THE SENDER'S ADDRESS. A hand-over carries the ceremony's reveal — the root's public key
 * plus its signature over (circle, this kind, the person, version, the key the seed derives) — one per circle the
 * person is in, and a receiver admits it when ONE reveal verifies against its own per-circle commitment
 * (identity/ceremonyCommitment.js), which every device of the person can compute from the root's public key. So
 * a hand-over is admitted from whichever address carried it, and refused from anyone who did not hold the phrase
 * at that moment: a revoked device cannot mint one (the same trust the root-revealed person-key statement has).
 * The sibling-address gate would have been weaker AND racy: the same ceremony retires addresses, and a survivor's
 * roster may fold that retire before its gate has read the hand-over's sender (measured 2026-09-16).
 *
 * A SELF IN NO CIRCLE has no commitment to verify a circle reveal against, and still rotates at a revoke (its old key is
 * the one the lost device holds). Its hand-over carries a SELF reveal instead: the same authority's signature over
 * (this kind, the person, version, the key), its commitment taken over the person instead of a circle — and since
 * every device of the self holds that authority's public key, the reveal proves the ceremony but not the carrier.
 * So this path is narrower than the circle path: it is taken only from a live sibling, and only for a version
 * above the one held.
 *
 * A landed key is stored through the monotonic vault write (a lower version never lands) and takes effect at
 * once. A sibling offline during the ceremony gets it by hold-forward, or asks on connect
 * (`requestFromSiblings`, the same connect-time kick the grants lane and the known-peers sync have); the answer
 * carries the same reveals, kept beside the key.
 */
import { makeSiblingCarry } from './siblingCarry.js';
import { b64encode, b64decode, verifyCeremonyReveal, ceremonyCommitment, personKeyFacts, personKeyPubKeyB64 } from '@onderling/core';

export const PERSON_KEY_CARRY = 'device-person-key';
/** The kind a self reveal signs — distinct from the circle reveal's, so neither can stand in for the other. */
export const PERSON_KEY_SELF_REVEAL = 'device-person-key-self';
export const PERSON_KEY_CATCHUP_SUBTYPES = Object.freeze({ request: 'device-person-key-catchup-request' });

/**
 * @param {object} a
 * @param {() => Promise<string[]>} a.siblings  the person's other proven device addresses
 * @param {(to: string, payload: object, opts?: object) => Promise<any>} a.sendToPeer
 * @param {() => ({ version: number, seed: Uint8Array, reveals?: Object<string, object> } | null)} a.current  this device's
 *   current key, with the ceremony's reveals per circle when it was handed one (a re-derived key has none to pass on)
 * @param {(k: { version: number, seed: Uint8Array, reveals: Object<string, object> }) => Promise<boolean>} a.store  the
 *   monotonic write; true when it landed
 * @param {string} a.selfPubKey  the person (the profile's chat pubKey — the subject every reveal names)
 * @param {(circleId: string) => (string|null)} a.ownCommitmentFor  this person's ceremony commitment in a circle
 * @param {(circleId: string) => (string|null)} [a.ownNonceFor]    the creation's nonce where this person founded it (the
 *                                                                 commitment there is made from it), else null
 * @param {() => (string|null)} [a.ownAuthorityPubKey]  this self's authority public key (b64): what a self reveal verifies against
 * @param {(info: { from: string, version: number }) => void} [a.onLanded]
 * @param {(reason: string, from: string) => void} [a.onRefused]
 */
export function createPersonKeySync({ siblings, sendToPeer, current, store, selfPubKey, ownCommitmentFor, ownNonceFor = () => null, ownAuthorityPubKey = () => null, onLanded = null, onRefused = null } = {}) {
  if (typeof siblings !== 'function') throw new Error('personKeySync: a `siblings` lookup is required');
  if (typeof sendToPeer !== 'function') throw new Error('personKeySync: `sendToPeer` is required');
  if (typeof current !== 'function') throw new Error('personKeySync: `current` is required');
  if (typeof store !== 'function') throw new Error('personKeySync: `store` is required');
  if (typeof selfPubKey !== 'string' || !selfPubKey) throw new Error('personKeySync: selfPubKey required');
  if (typeof ownCommitmentFor !== 'function') throw new Error('personKeySync: `ownCommitmentFor` is required');
  const refuse = (reason, from) => { try { onRefused?.(reason, from); } catch { /* observability never throws */ } };
  const { carry } = makeSiblingCarry({ siblings, sendToPeer, onWarn: (m) => console.warn(m.replace('[sibling-carry]', '[person-key]')) });

  async function fromOwnDevice(fromAddr) {
    let addrs = [];
    try { addrs = (await siblings()) ?? []; } catch { return false; }
    return addrs.includes(fromAddr);
  }
  const hasSelfReveal = (k) => !!(k?.selfReveal && typeof k.selfReveal === 'object');
  const wireOf = (k) => (k && ((k.reveals && Object.keys(k.reveals).length) || hasSelfReveal(k))
    ? {
      // the SELF this key is: a device holds several (the general persona and its personas), each with its own key —
      // the receiver routes by it and admits only under that self's own commitment (`routePersonKeySync`)
      subtype: PERSON_KEY_CARRY, subject: selfPubKey, version: k.version, seed: b64encode(k.seed), reveals: k.reveals ?? {},
      ...(hasSelfReveal(k) ? { selfReveal: k.selfReveal } : {}),
      // the chain and the older seeds ride along: a survivor answers a contact's pull, and opens what was sealed to an older version
      links: Array.isArray(k.links) ? k.links : [],
      previous: (Array.isArray(k.previous) ? k.previous : []).map((p) => ({ version: p.version, seed: b64encode(p.seed) })),
      // the link key's PUBLIC half — a sibling builds cards and answers pulls with it; its seed never travels
      ...(typeof k.linkKeyPub === 'string' && k.linkKeyPub ? { linkKeyPub: k.linkKeyPub } : {}),
    }
    : null);
  const parse = (payload) => {
    if (!Number.isInteger(payload?.version) || payload.version < 1 || typeof payload?.seed !== 'string') return null;
    const reveals = payload.reveals && typeof payload.reveals === 'object' ? payload.reveals : {};
    const selfReveal = payload.selfReveal && typeof payload.selfReveal === 'object' ? payload.selfReveal : null;
    if (!Object.keys(reveals).length && !selfReveal) return null;
    let seed = null;
    try { seed = b64decode(payload.seed); } catch { return null; }
    if (!(seed instanceof Uint8Array) || seed.length !== 32) return null;
    const previous = [];
    for (const p of Array.isArray(payload.previous) ? payload.previous : []) {
      try { const ps = b64decode(p.seed); if (Number.isInteger(p.version) && ps instanceof Uint8Array && ps.length === 32) previous.push({ version: p.version, seed: ps }); } catch { /* skip */ }
    }
    return {
      version: payload.version, seed, reveals, links: Array.isArray(payload.links) ? payload.links : [], previous,
      ...(selfReveal ? { selfReveal } : {}),
      ...(typeof payload.linkKeyPub === 'string' && payload.linkKeyPub ? { linkKeyPub: payload.linkKeyPub } : {}),
    };
  };
  /** ONE reveal that verifies against this person's own commitment in that circle admits the hand-over. */
  const rootSpoke = (k) => {
    let pubKey = null;
    try { pubKey = personKeyPubKeyB64(k.seed); } catch { return false; }
    const facts = personKeyFacts({ version: k.version, pubKey });
    for (const [circleId, reveal] of Object.entries(k.reveals)) {
      let commitment = null;
      try { commitment = ownCommitmentFor(circleId); } catch { commitment = null; }
      if (!commitment) continue;
      let nonce = null;
      try { nonce = ownNonceFor(circleId) ?? null; } catch { nonce = null; }
      if (verifyCeremonyReveal(reveal, { circleId, kind: PERSON_KEY_CARRY, subject: selfPubKey, authorRef: selfPubKey, commitment, facts, nonce })) return true;
    }
    return false;
  };
  /** The self reveal verifies against this self's own authority, over the person instead of a circle. */
  const selfSpoke = (k) => {
    if (!k.selfReveal) return false;
    let authority = null;
    try { authority = ownAuthorityPubKey(); } catch { authority = null; }
    if (typeof authority !== 'string' || !authority) return false;
    let pubKey = null;
    try { pubKey = personKeyPubKeyB64(k.seed); } catch { return false; }
    return verifyCeremonyReveal(k.selfReveal, {
      circleId: selfPubKey, kind: PERSON_KEY_SELF_REVEAL, subject: selfPubKey, authorRef: selfPubKey,
      commitment: ceremonyCommitment(authority, selfPubKey), facts: personKeyFacts({ version: k.version, pubKey }),
    });
  };

  return {
    subtypes: { carry: PERSON_KEY_CARRY, ...PERSON_KEY_CATCHUP_SUBTYPES },

    /** The ceremony's act: hand the current key to every surviving sibling (best-effort; catch-up is the floor). */
    async carryCurrent({ exclude = [] } = {}) {
      const wire = wireOf(current());
      if (!wire) return { attempted: 0, skipped: 'no-key-or-no-reveals', outcomes: [] };
      return carry(wire, { exclude });
    },

    /** CATCH-UP: ask every sibling for its current key; any one answer at or above mine is enough. */
    async requestFromSiblings() {
      const r = await carry({ subtype: PERSON_KEY_CATCHUP_SUBTYPES.request, subject: selfPubKey }, { quiet: true });
      return { requested: r.outcomes.filter((o) => !o.error).length };
    },

    handlers: {
      [PERSON_KEY_CARRY]: async (fromAddr, payload) => {
        if (payload?.subtype !== PERSON_KEY_CARRY) return;
        // another self's key is never adopted here, whatever it claims: the router hands each self only its own, and
        // the reveal below binds it to THIS self's root
        if (payload.subject !== selfPubKey) { refuse('another-self', fromAddr); return; }
        const k = parse(payload);
        if (!k) { refuse('malformed', fromAddr); return; }
        if (!rootSpoke(k)) {
          if (!selfSpoke(k)) { refuse('no-root-reveal', fromAddr); return; }
          if (!((current()?.version ?? 0) < k.version)) { refuse('not-newer', fromAddr); return; }
          if (!(await fromOwnDevice(fromAddr))) { refuse('not-a-sibling', fromAddr); return; }
        }
        let landed = false;
        try { landed = await store(k); } catch { refuse('store-failed', fromAddr); return; }
        if (landed) { try { onLanded?.({ from: fromAddr, version: k.version }); } catch { /* observability never throws */ } }
      },
      [PERSON_KEY_CATCHUP_SUBTYPES.request]: async (fromAddr, payload) => {
        if (payload?.subtype !== PERSON_KEY_CATCHUP_SUBTYPES.request) return;
        if (payload.subject !== selfPubKey) { refuse('another-self', fromAddr); return; }
        if (!(await fromOwnDevice(fromAddr))) { refuse('not-a-sibling', fromAddr); return; }
        const wire = wireOf(current());
        if (!wire) return;
        try { await sendToPeer(fromAddr, wire, { guarantee: 'hold-forward' }); } catch { /* the asker retries on its next connect */ }
      },
    },
  };
}

/**
 * ONE LANE, A KEY PER SELF. A device holds several selves — the general persona and its personas — and each has its own
 * person key, its own siblings (the devices holding THAT self) and its own root commitment. The router hands a
 * hand-over (or a catch-up request) to the self its `subject` names, and that self admits it only when one of its root
 * reveals verifies against ITS commitment — so a payload that claims a self, authorised by another self's root, lands
 * nowhere. A subject this device does not hold is refused and said (kind + the sender's id), never guessed.
 * @param {object} a
 * @param {(subject: string) => (ReturnType<typeof createPersonKeySync>|null)} a.instanceFor  the self's sync, or null
 * @param {() => Array<ReturnType<typeof createPersonKeySync>>} a.all  every held self's sync (the connect-time ask)
 * @param {(reason: string, from: string) => void} [a.onRefused]
 */
export function routePersonKeySync({ instanceFor, all, onRefused = null } = {}) {
  if (typeof instanceFor !== 'function' || typeof all !== 'function') throw new Error('routePersonKeySync: `instanceFor` and `all` are required');
  const refuse = (reason, from) => { try { onRefused?.(reason, from); } catch { /* observability never throws */ } };
  const route = (subtype) => async (fromAddr, payload) => {
    if (payload?.subtype !== subtype) return;
    const subject = typeof payload.subject === 'string' && payload.subject ? payload.subject : null;
    const self = subject ? instanceFor(subject) : null;
    if (!self) { refuse(subject ? 'unknown-self' : 'no-subject', fromAddr); return; }
    await self.handlers[subtype](fromAddr, payload);
  };
  return {
    subtypes: { carry: PERSON_KEY_CARRY, ...PERSON_KEY_CATCHUP_SUBTYPES },
    handlers: {
      [PERSON_KEY_CARRY]: route(PERSON_KEY_CARRY),
      [PERSON_KEY_CATCHUP_SUBTYPES.request]: route(PERSON_KEY_CATCHUP_SUBTYPES.request),
    },
    /** CATCH-UP for every held self: each asks its own siblings. */
    async requestFromSiblings() {
      let requested = 0;
      for (const s of all()) { try { requested += (await s.requestFromSiblings())?.requested ?? 0; } catch { /* next self */ } }
      return { requested };
    },
    /** The sync of one held self (the ceremony carries each rotated self's key through its own). */
    forSelf: (subject) => instanceFor(subject),
  };
}
