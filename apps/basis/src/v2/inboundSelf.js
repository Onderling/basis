/**
 * WHICH SELF A MESSAGE IS FOR, decided once at the door (the persona wall, 2026-12-26: personas on one device are walled
 * from each other). Every persona's transports feed one receive path; until this, each handler found the self it acts
 * for from the address the message came to (`to`) on its own, and a handler that did not ask acted as the general
 * persona, whoever the message was written to.
 *
 * Two parts, both shared by every shell (web, phone, box):
 *
 * - `makeInboundSelfDispatch`: the ONE inbound dispatcher. It asks the agent once which of this device's selves owns the
 *   address a message came to and hands the message on with that self (`self`): `{ id, key }`, the persona id and the
 *   key a local call is made AS (`key` null for the general persona, whose calls are made as nobody in particular).
 *   `self: null` means no self of mine owns that address: nobody here is asked as anyone for it.
 * - `perSelf`: an inbound handler built for ONE self. The entry builds its handler once per self, with the device's
 *   `callSkill` made AS that self (the waist's `actAs`), so what it writes is that persona's. A message whose address
 *   no self owns is refused by it; a message with no address at all is the general persona's (as `selfOfAddress` says).
 */

/** What a router takes as "not handed on" (peerRouter's NOT_TAKEN shape). */
const REFUSED = Object.freeze({ refused: true });

/**
 * @param {object} o
 * @param {(to: string|null) => Promise<{id: string, key: string|null}|null>} o.selfOf  the agent's `selfOfAddress`
 * @param {(env: object) => any} o.handOn  the shell's router (and whatever the agent puts before it)
 * @returns {(env: object) => Promise<any>}  resolves to the verdict `handOn` gave
 */
export function makeInboundSelfDispatch({ selfOf, handOn }) {
  if (typeof selfOf !== 'function') throw new Error('makeInboundSelfDispatch: selfOf required');
  if (typeof handOn !== 'function') throw new Error('makeInboundSelfDispatch: handOn required');
  return async function inboundSelfDispatch(env) {
    let self = null;
    try { self = (await selfOf(typeof env?.to === 'string' && env.to ? env.to : null)) ?? null; } catch { self = null; }
    return handOn({ ...(env ?? {}), self });
  };
}

/**
 * An inbound handler built per self. `build(self, callAs)` returns the handler for that self; `callAs` is the device's
 * `callSkill` made as that self. The entry it returns has the router's handler shape `(from, payload, ctx)`.
 *
 * The self is the dispatcher's (`ctx.self`). Called without the dispatcher (a test, a message handed on from inside
 * another), the entry asks `selfOf(ctx.to)` itself, the same answer.
 *
 * @param {object} o
 * @param {Function} o.callSkill  the device's waist
 * @param {(to: string|null) => Promise<{id: string, key: string|null}|null>} [o.selfOf]  absent: the general persona
 * @param {(why: string) => void} [o.onRefused]
 * @param {(self: {id: string, key: string|null}, callAs: Function) => Function} build
 */
export function perSelf({ callSkill, selfOf = null, onRefused = null }, build) {
  const built = new Map();
  const handlerFor = (self) => {
    const id = self.id ?? 'default';
    if (!built.has(id)) {
      const callAs = self.key
        ? (app, op, args, ctx) => callSkill(app, op, args, { ...(ctx ?? {}), actAs: self.key })
        : callSkill;
      built.set(id, build(self, callAs));
    }
    return built.get(id);
  };
  return async function selfDoor(from, payload, ctx = {}) {
    let self;
    if (ctx && Object.prototype.hasOwnProperty.call(ctx, 'self')) self = ctx.self;
    else if (typeof selfOf === 'function') {
      try { self = (await selfOf(ctx?.to ?? null)) ?? null; } catch { self = null; }
    } else self = { id: 'default', key: null };
    if (!self || typeof self !== 'object') {
      try { onRefused?.('no-self-owns-the-address'); } catch { /* the log never breaks a receive */ }
      return REFUSED;
    }
    return handlerFor(self)(from, payload, ctx);
  };
}
