/**
 * AFTER A CIRCLE ROOT MOVED, this device presents a new address in every circle of the persona. Two steps follow, each
 * time: the per-circle identities are registered, so what is sealed to the new addresses opens here; then whoever must
 * know is told (a shell registers the new addresses on its relays). Two functions and not one, because some moves do
 * something between them. Neither throws: a move that happened is not undone by what follows it.
 *
 * The registration is awaited, so a listener finds the new identities in place when it hears of the move.
 */
import { installCircleSigningIdentities } from '../../v2/circleSigningIdentity.js';

/**
 * @param {object} a
 * @param {(circleId: string) => string|null} a.circleAddressFor
 * @param {(circleId: string) => object} a.circleIdentityFor
 * @param {(address: string, identity: object, meta?: object) => boolean} a.registerCircleSelf
 */
export function createCircleRootMove({ circleAddressFor, circleIdentityFor, registerCircleSelf }) {
  const listeners = new Set();
  return {
    /** Register this device's identity in each circle, at the address it presents now. One that fails never costs the
     *  others theirs. `tag` and `when` say in the log which move it was. */
    async installIn(circleIds, { tag, when }) {
      for (const circleId of circleIds) {
        const failed = (why = '') => console.warn(`[${tag}] no per-circle signing identity for ${circleId} ${when}${why}`);
        try {
          await installCircleSigningIdentities({ circleIds: [circleId], circleAddressFor, circleIdentityFor, registerSelfIdentity: registerCircleSelf, onFailed: () => failed() });
        } catch (err) { failed(`: ${err?.message ?? err}`); }
      }
    },
    /** Tell everyone who listens; best-effort for each, and waited for. */
    async tell({ epoch, circleIds }) {
      await Promise.all([...listeners].map(async (fn) => { try { await fn({ epoch, circleIds }); } catch { /* a shell's re-registration is best-effort */ } }));
    },
    /** @returns {() => void} stops listening */
    onMoved(fn) {
      if (typeof fn !== 'function') return () => {};
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
