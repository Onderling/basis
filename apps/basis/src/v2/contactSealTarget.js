/**
 * WHAT A DIRECT MESSAGE IS SEALED FROM AND TO: the one decision the seal makes (`contactSeal.sealFor`) and the
 * thread header says (`contactSeal.statusFor`). They used to decide apart: the header asked the DEFAULT persona's key,
 * while the seal of a contact filed under a persona came from that persona's key, or was not made when that persona had
 * none. The header then said the strong case (silence) for a message that went sealed to a device only. Now both
 * ask this, so what the header says is what the seal does.
 *
 * Three branches, in this order:
 * - in a CIRCLE (`circleId`): from the persona I am in that circle, to the key that member's row there names (another
 *   persona's key on it would tell them who else I am);
 * - to a contact filed under a PERSONA: from that persona's person key, to the contact's current key (never the default's);
 * - otherwise: from my default person key, to the contact's current key.
 * Either key unknown: null, and the message goes sealed to the device only.
 *
 * @param {object} a
 * @param {string} a.peerAddr
 * @param {string|null} [a.circleId]
 * @param {string|null} [a.contactId]  the thread's contact id (which persona the contact is filed under); the address otherwise
 * @param {object} a.keys  the agent's readers
 * @param {(circleId: string) => object|null} a.keys.circlePersonaKey   my person key as the persona I am in that circle
 * @param {(circleId: string, addr: string) => Promise<object|null>} a.keys.memberKeyOf   the key that member's row names there
 * @param {(ref: string) => Promise<{personaId?: string}|null>} a.keys.contactSelf   the persona a contact is filed under (null: the default)
 * @param {(personaId: string) => object|null} a.keys.personaKey   that persona's person key
 * @param {() => object|null} a.keys.defaultKey   my default person key
 * @param {(addr: string) => Promise<object|null>} a.keys.contactKeyOf   the contact's current person key
 * @returns {Promise<{ via: 'circle'|'persona'|'default', from: object, to: { version: number, pubKey: string } } | null>}
 */
export async function contactSealTarget({ peerAddr, circleId = null, contactId = null, keys } = {}) {
  if (circleId) {
    const from = keys.circlePersonaKey(circleId) ?? null;
    const to = from?.seed ? (await keys.memberKeyOf(circleId, peerAddr)) ?? null : null;
    if (!to?.pubKey || !Number.isInteger(to.version)) return null;
    return { via: 'circle', from, to: { version: to.version, pubKey: to.pubKey } };
  }
  const self = await keys.contactSelf(contactId ?? peerAddr).catch(() => null);
  if (self?.personaId) {
    const from = keys.personaKey(self.personaId) ?? null;
    const to = from ? await keys.contactKeyOf(peerAddr) : null;
    return from && to ? { via: 'persona', from, to } : null;
  }
  const from = keys.defaultKey() ?? null;
  const to = from ? await keys.contactKeyOf(peerAddr) : null;
  return from && to ? { via: 'default', from, to } : null;
}
