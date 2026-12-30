/**
 * WHICH WIRE ADDRESS A PEER HAS ON EACH TRANSPORT (decision 2026-12-04): the one view the send path reads and fills.
 * The relay knows a peer by their key, NKN by an address of its own.
 *
 * Two questions, because a device holds several selves:
 * - `addressesOf(id)`: for the default persona's router. The kept contact's NKN address goes first (the one their card
 *   named and proved), then whatever the shell's peer graph learned.
 * - `addressesForSelf(id, self)`: for a send of a second persona. Only a contact filed under THAT persona answers. The
 *   peer graph is the whole device's and does not say who learned an address, so it is never read here: a persona that
 *   wrote to an address only another persona was given would show the receiver that the two are one person.
 */
import { personaOfContact, DEFAULT_PERSONA } from '../../v2/contactPersona.js';

/**
 * @param {object} a
 * @param {() => object|null} a.graph  the shell's peer graph, read late (it is built after the agent); null → knows nothing
 * @param {(id: string) => Promise<{row: object}|null>} a.keptContactOf
 * @param {(personaId: string) => string|null} a.selfKeyOf  the chat key of a persona this device runs
 * @param {(rec: object) => Promise<*>} a.upsert
 */
export function createPeerAddressView({ graph, keptContactOf, selfKeyOf, upsert }) {
  const rowOf = async (id) => { try { return (await keptContactOf(id))?.row ?? null; } catch { return null; } };
  const nknOf = (row) => (typeof row?.nknAddr === 'string' && row.nknAddr ? { nkn: row.nknAddr } : {});
  return Object.freeze({
    get: async (id) => (await graph()?.get?.(id)) ?? null,
    addressesOf: async (id) => ({ ...((await graph()?.addressesOf?.(id)) ?? {}), ...nknOf(await rowOf(id)) }),
    addressesForSelf: async (id, self) => {
      const row = await rowOf(id);
      const persona = personaOfContact(row);
      if (!self || !persona || persona === DEFAULT_PERSONA || selfKeyOf(persona) !== self) return {};
      return nknOf(row);
    },
    upsert,
  });
}
