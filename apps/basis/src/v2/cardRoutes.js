/**
 * THE ROUTES ON A CONTACT CARD, and which of them the person leaves off when sharing (decision 2026-12-03, "NKN per
 * persona, switched on by the person": when sharing your contact you can leave routes off the card, where there is more
 * than one).
 *
 * A card can name two kinds of route: the RELAY (the address on a connection point, `peerAddr`, with the relays it is on)
 * and the persona's own NKN address (`nknAddr`, with its two proofs). Each is a tick on the share screen; at least one
 * stays, since a card with no route names a person nobody can write to. One answer for the agent that writes the card
 * and both shells that paint the ticks.
 */

/** The routes a card can carry, in the order the ticks are shown. */
export const CARD_ROUTES = Object.freeze(['relay', 'nkn']);

/** The routes a card (decoded, or the writer's own args) carries. */
export function cardRoutesOf(card) {
  const on = [];
  if (!card || typeof card !== 'object') return on;
  // the relay route is the relays the card names (its `peerAddr` is the address on them); a card with no relay has none
  if (Array.isArray(card.relays) && card.relays.length) on.push('relay');
  if (typeof card.nknAddr === 'string' && card.nknAddr) on.push('nkn');
  return on;
}

/** The `routes` argument as a list: a comma list of known routes; absent or empty = every route. */
export function routesWanted(arg) {
  if (arg === undefined || arg === null || arg === '') return null;
  const list = (Array.isArray(arg) ? arg : String(arg).split(',')).map((r) => String(r).trim()).filter((r) => CARD_ROUTES.includes(r));
  return list;
}

/**
 * The card writer's args with the routes not ticked left off. Asked for routes that leave none of the card's own, it
 * refuses (`one-route-stays`) rather than hand out a card that names no way to reach the person.
 * @param {object} args  the writer's args (peerAddr, relays, nknAddr, nknProof, nknKeyProof, …)
 * @param {string|string[]|null|undefined} routesArg
 * @returns {{ args: object } | { error: 'one-route-stays' }}
 */
export function keepCardRoutes(args, routesArg) {
  const wanted = routesWanted(routesArg);
  if (wanted === null) return { args };
  const had = cardRoutesOf(args);
  if (had.length && !had.some((r) => wanted.includes(r))) return { error: 'one-route-stays' };
  const out = { ...args };
  if (!wanted.includes('relay') && had.includes('relay')) { delete out.peerAddr; delete out.relays; }
  if (!wanted.includes('nkn')) { delete out.nknAddr; delete out.nknProof; delete out.nknKeyProof; }
  return { args: out };
}

/**
 * A tick flipped on the share screen: the new list of ticked routes, or the same list when the flip would leave none.
 * Only a route the card can carry (`available`) counts.
 */
export function flipCardRoute(available, ticked, route) {
  const can = (Array.isArray(available) ? available : []).filter((r) => CARD_ROUTES.includes(r));
  const now = (Array.isArray(ticked) ? ticked : can).filter((r) => can.includes(r));
  if (!can.includes(route)) return now;
  const next = now.includes(route) ? now.filter((r) => r !== route) : CARD_ROUTES.filter((r) => r === route || now.includes(r));
  return next.length ? next : now;
}
