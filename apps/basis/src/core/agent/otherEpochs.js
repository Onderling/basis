/**
 * ASKING FROM THE OTHER EPOCHS' ADDRESSES, WITHOUT MOVING. A restored device does not know which of its addresses the
 * members hold. For the time of one search it also listens at the addresses its other epochs give each circle, as it does
 * at a former one, and puts one question to every member from each of them at once. The device itself stays where it is.
 *
 * Side by side, because a member's door says nothing to an address it refuses: the greeting from there is waited for in
 * vain, and one after the other those waits add up to minutes.
 *
 * Each question may speak only as the address it is asked from (`requireSendAs`): it is never held for later and never
 * leaves as anybody else. The two lanes a ceremony signs in are asked: a member who still admits only a lower epoch than
 * the one the device goes to cannot answer it there, and what their circle waits for has to come now.
 * `close` ends it all, whatever came of it: the addresses are no longer ours, and the connections they were on are renewed.
 * A relay has no frame that gives an address back, and lets one connection hold so many (64): closed on this side only,
 * each kept its place, and after a few epochs in eight circles the relay refused every address, the right ones too (phone
 * walk 2026-12-16). `room` says how many more fit now.
 */
import { deriveCircleRoot, deriveCircleAddress, circleIdentity, circleAddressSigner } from '@onderling/core';
import { VaultMemory } from '@onderling/vault';
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';
import { MEMBERSHIP_CATCHUP_SUBTYPES } from '../../v2/membershipRail.js';
import { KEY_CATCHUP_SUBTYPES } from '../../v2/keyRail.js';

/** How many addresses a relay lets one connection hold: the relay's own ceiling, the same number (pinned by a test). */
export const RELAY_ADDRESSES_PER_CONNECTION = param({ key: 'circle.relayAddressesPerConnection', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 64 });
/** A search goes on with this many at a time where a connection looks full. */
const FEWEST_AT_ONCE = param({ key: 'circle.restoreSeekFewestAtOnce', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 8 });

/**
 * @param {object} a
 * @param {object} a.secure   the secure agent: whether it holds an address already, and forgetting one (off every relay too)
 * @param {(address: string, identity: object, meta: {circleId: string}) => boolean} a.register  one more address of ours
 * @param {{tell: Function}} a.rootMove   who listens for a move (circleRootMove.js): the shells register what
 *   `addressesFor` says, on the relays the circle rides
 * @param {(circleId: string) => object[]|null} a.relaysFor  the relays a circle's self speaks on, null for the default's
 * @param {(to: string, payload: object, opts: object) => Promise<unknown>} a.send  the agent's send gate
 */
export function createOtherEpochs({ secure, register, rootMove, relaysFor, send }) {
  const portsOf = (circleIds) => [...new Map(circleIds.flatMap((c) => relaysFor(c) ?? secure.relays?.list?.() ?? [])
    .filter((r) => r?.port).map((r) => [`${r.url}@${r.identity ?? ''}`, r.port])).values()];
  // what a connection asks for, and what it took off again but the relay still counts
  const placesOf = (port) => new Set([...(port.addresses ?? []), ...(port.registrations?.taken ?? [])]).size;
  const holds = (address) => Boolean(secure.agent.security?.selfIdentityFor?.(address));
  const open = new Map();   // circleId → [{ address, sign, epoch }]
  return {
    /** The extra addresses listened at in a circle now: `[{address, sign}]`, as a former address is given to the shells. */
    addressesFor: (circleId) => (open.get(circleId) ?? []).map(({ address, sign }) => ({ address, sign })),
    /** How many more addresses fit on the fullest connection these circles ride. */
    room: (circleIds) => Math.max(FEWEST_AT_ONCE, RELAY_ADDRESSES_PER_CONNECTION - Math.max(0, ...portsOf(circleIds).map(placesOf))),
    /**
     * @param {object} a
     * @param {Uint8Array} a.profileSeed
     * @param {Array<{circleId: string, epoch: number}>} a.at
     */
    async listenAt({ profileSeed, at }) {
      const circleIds = [...new Set(at.map((p) => p.circleId))];
      const seeds = new Map();
      const mine = [];
      const close = async () => {
        let gone = false;
        for (const p of mine.splice(0)) {
          const left = (open.get(p.circleId) ?? []).filter((x) => x.address !== p.address);
          if (left.length) open.set(p.circleId, left); else open.delete(p.circleId);
          if (!p.added) continue;   // ours before the search (a former address): it stays
          try { secure.forgetSelfIdentity(p.address); gone = true; } catch (err) { console.warn(`[restore-epoch] an address tried in ${p.circleId} was not closed: ${err?.message ?? err}`); }
        }
        if (gone) await Promise.all(portsOf(circleIds).map((p) => p.renew?.()));
      };
      try {
        for (const { circleId, epoch } of at) {
          if (!seeds.has(epoch)) seeds.set(epoch, deriveCircleRoot(profileSeed, epoch));
          const seed = seeds.get(epoch);
          const address = deriveCircleAddress(seed, circleId);
          const place = { circleId, epoch, address, sign: circleAddressSigner(seed, circleId), added: !holds(address) };
          mine.push(place);
          open.set(circleId, [...(open.get(circleId) ?? []), place]);
          if (place.added) register(address, await circleIdentity(seed, circleId, new VaultMemory()), { circleId });
        }
        await rootMove.tell({ epoch: null, circleIds });   // nothing moved: the shells register again, these addresses too
      } catch (err) { await close(); throw err; }
      return {
        /** The epoch whose address this is in the circle, or null. */
        epochOf: (circleId, address) => mine.find((p) => p.circleId === circleId && p.address === address)?.epoch ?? null,
        /** One question from every address to every member address, none waiting for another; each names the `asker`. */
        ask: (membersAt, asker) => {
          for (const p of mine) {
            for (const to of membersAt.get(p.circleId) ?? []) {
              for (const subtype of [MEMBERSHIP_CATCHUP_SUBTYPES.request, KEY_CATCHUP_SUBTYPES.request]) {
                Promise.resolve(send(to, { subtype, circleId: p.circleId, answerEmpty: true, asker }, {
                  circleId: p.circleId, sendAs: p.address, requireSendAs: true, guarantee: 'now', retryDelays: [],
                })).catch(() => { /* refused there, or away: no answer is the answer */ });
              }
            }
          }
        },
        /** One message to one member address, as the address of this epoch and no other; it throws when it did not leave. */
        say: async ({ circleId, epoch, to, payload }) => {
          const place = mine.find((p) => p.circleId === circleId && p.epoch === epoch);
          if (!place) throw new Error(`epoch ${epoch} is not listened at in ${circleId}`);
          const sent = await send(to, payload, { circleId, sendAs: place.address, requireSendAs: true, guarantee: 'now' });
          if (sent?.reason && sent.delivered === false) throw new Error(sent.reason);
        },
        close,
      };
    },
  };
}
