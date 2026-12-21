/**
 * A MEMBER WITH NO ADDRESS IS ASKED FOR. An address is told once, when someone joins or moves; a word told once can be
 * lost, and the member cannot repeat it themself: a device refuses a key that is on no roster of its own. So the
 * membership catch-up (a start, a reconnect, a join) names the members this device has no address for, and whoever
 * answers it sends the proven addresses it holds, in the announcement every address travels in. The receiver's door
 * decides as it always does: the address's own proof, and the member's word for it.
 *
 * BOTH WAYS IN ONE ASK. Two members who missed each other mostly missed both ways, and the one who did not ask would
 * still refuse the asker. So the answerer also tells the members the asker had missed where the asker is. They take that
 * only with the asker's own word, and the answerer may not have heard it yet (an address told early stands on its list
 * without). So the ask BRINGS the asker's own announcement: for the address the ask came from and the member that address
 * belongs to, this device takes it through its own announce door, and passes on what the door took, as its roster now
 * holds it (an announcement's fields only, never the object that came).
 *
 * Nobody missing: nothing more on the wire. Nobody holds it: no answer, and the next start asks again.
 */
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';
import { CIRCLE_ADDRESS_ANNOUNCE_KIND, announcementsFromRoster, selfWebidOf } from './circleAddressAnnounce.js';

/** The most members one ask names, and the most addresses one answer carries. The next start asks for the rest. */
export const MISSING_ADDRESSES_MAX = param({ key: 'circle.missingAddressesMax', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 50 });

const addressesOf = (row) => [row?.circleAddress, ...(Array.isArray(row?.circleAddresses) ? row.circleAddresses.map((x) => (typeof x === 'string' ? x : x?.address)) : [])].filter(Boolean);
const namesIn = (list) => [...new Set((Array.isArray(list) ? list : []).filter((w) => typeof w === 'string' && w))].slice(0, MISSING_ADDRESSES_MAX);

/**
 * Which of these members still have no address on this device: what the offer to fall back on the main address asks
 * (addressFallback.js). Somebody who is no longer in the circle is not missing one.
 * @param {(app: string, op: string, args: object) => Promise<any>} callSkill
 * @returns {(members: Array<{circleId: string, webid: string}>) => Promise<Array<{circleId: string, webid: string}>|null>}
 *   null when a roster could not be read
 */
export const membersStillWithoutAddress = (callSkill) => async (members) => {
  const left = [];
  for (const circleId of new Set(members.map((m) => m.circleId))) {
    const rows = (await callSkill('pinboard', 'listGroupMembers', { groupId: circleId }))?.members;
    if (!Array.isArray(rows)) return null;
    const without = new Set(rows.filter((r) => !addressesOf(r).length).map((r) => r?.webid));
    left.push(...members.filter((m) => m.circleId === circleId && without.has(m.webid)));
  }
  return left;
};

/**
 * The two halves, as the membership catch-up takes them.
 * @param {object} a
 * @param {object} a.agent
 * @param {(addr: string, payload: object, opts?: object) => any} a.sendToPeer
 */
export function missingAddressHooks({ agent, sendToPeer }) {
  const rowsOf = async (circleId) => {
    try { return (await agent.callSkill('pinboard', 'listGroupMembers', { groupId: circleId }))?.members ?? []; } catch { return []; }
  };
  return {
    /** The members on this device's roster it has no address for. */
    noAddressFor: async (circleId) => {
      const me = selfWebidOf(agent, circleId);
      return namesIn((await rowsOf(circleId)).filter((m) => m?.webid !== me && !addressesOf(m).length).map((m) => m?.webid));
    },
    /** Answer an ask that named some. Who may ask is settled before this (the catch-up's `mayServe`). */
    tellAddresses: async ({ circleId, to, names, own = null }) => {
      const wanted = new Set(namesIn(names));
      if (!wanted.size) return;
      const said = own && typeof own === 'object' && own.circleId === circleId && own.circleAddress === to ? own : null;
      if (said) {
        try { await agent.takePeerMessage?.({ from: to, payload: { subtype: CIRCLE_ADDRESS_ANNOUNCE_KIND, circleId, announcements: [said], ts: Date.now() } }); } catch { /* the answer does not wait on it */ }
      }
      const rows = await rowsOf(circleId);
      const asker = rows.find((m) => addressesOf(m).includes(to))?.webid ?? null;
      const known = announcementsFromRoster({ members: rows, circleId });
      const found = known.filter((a) => wanted.has(a.memberWebid) && a.memberWebid !== asker);
      if (!found.length) return;
      await sendToPeer(to, { subtype: CIRCLE_ADDRESS_ANNOUNCE_KIND, circleId, announcements: found, ts: Date.now() }, { circleId });
      // the asker as THIS device now holds them: what its own door took of their announcement (read after the door), in an
      // announcement's own fields only. Never the asker's object itself: one the door refused, or one carrying more than an
      // announcement, would otherwise reach every member named, whatever its size.
      const askers = known.filter((a) => a.memberWebid === asker);
      const me = selfWebidOf(agent, circleId);
      const missed = found.map((a) => a.memberWebid).filter((w) => w !== me);
      if (askers.length && missed.length) {
        await agent.callSkill('pinboard', 'broadcastCircleAddresses', { groupId: circleId, announcements: askers, to: missed });
      }
    },
  };
}
