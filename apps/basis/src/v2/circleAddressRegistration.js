/**
 * basis v2 — registering per-circle addresses on a relay, SCOPED (G13 step B's missing production half).
 *
 * Step B built the mechanism — `Transport.addAddress` + replay-on-reconnect — and only tests ever called
 * it. This is the caller, and its shape is dictated by Frits' relay-diversity rule (2026-07-28,
 * `docs/decisions.md`):
 *
 *   **A per-circle address is registered ONLY on relays that circle rides.**
 *
 * The G13 concession — "the relay you chose can correlate your circles" — is PER RELAY. Someone whose
 * circles ride different relays is unlinkable to every one of them, because no single relay sees two of
 * their addresses. Register everything everywhere and that property is silently gone: each relay is handed
 * a linkage it could never observe on its own. So the scoping here is not an optimisation; it is the
 * difference between a per-relay concession and a global one.
 *
 * The scoping source is the connection-points store (`circlesFor(url)`), which the invites already
 * populate. A circle with no recorded point rides the deployment default and registers there alone.
 */

import { POINT_KIND } from './connectionPoints.js';

/**
 * Register this device's per-circle addresses on ONE relay socket, scoped to the circles that ride it.
 *
 * Safe to call repeatedly (addAddress is idempotent; replay covers reconnects) and safe before the flip:
 * registering is harmless while senders still resolve the old way — that is the A/B-parallel design.
 *
 * @param {object} a
 * @param {object} a.transport            the relay transport (must support aliases)
 * @param {string} a.relayUrl             which relay this socket is connected to
 * @param {string[]} a.circleIds          ALL my circles — scoping happens here, not at the caller
 * @param {(circleId: string) => string|null|Promise<string|null>} a.circleAddressFor
 *   the proven per-circle address (derived at join, on the roster)
 * @param {(url: string) => string[]} [a.circlesForPoint]   the connection-points mapping; absent ⇒ no
 *   store, every circle is treated as riding the default
 * @param {string|null} [a.defaultRelayUrl]  the deployment default relay
 * @param {(err: Error, circleId: string) => void} [a.onError]
 * @param {(circleId: string) => Array<{address: string, sign: Function}>} [a.formerAddressesFor]  the address this
 *   device's previous root gives the circle (`agent.formerCircleAddressesFor`): registered only where the circle's
 *   current one is, never on a relay of another circle (two addresses of one circle on one socket link nothing new)
 * @returns {Promise<{registered: string[], skippedOffRelay: string[], noAddress: string[], failed: string[]}>}
 */
export async function registerCircleAddresses({
  formerAddressesFor = null,
  alsoAddresses = [],   // [{ address, sign }] — the person address (see below)
  transport,
  relayUrl,
  circleIds = [],
  circleAddressFor,
  circleAddressSignerFor = null,
  circlesForPoint = null,
  defaultRelayUrl = null,
  onError = null,
} = {}) {
  const out = { registered: [], skippedOffRelay: [], noAddress: [], failed: [] };
  if (!transport?.supportsAliases || typeof transport.addAddress !== 'function') return out;
  if (typeof circleAddressFor !== 'function' || !relayUrl) return out;

  // Which circles ride THIS relay. With a points store: exactly its mapping, plus unmapped circles when
  // this is the default. Without one: everything rides the default (the single-relay world).
  const mapped = typeof circlesForPoint === 'function' ? circlesForPoint(relayUrl) ?? [] : null;
  const isDefault = defaultRelayUrl != null && relayUrl === defaultRelayUrl;

  for (const circleId of circleIds) {
    if (!circleId) continue;

    let ridesHere;
    if (mapped === null) {
      ridesHere = isDefault || defaultRelayUrl == null;   // no store at all ⇒ single-relay world
    } else if (mapped.includes(circleId)) {
      ridesHere = true;
    } else {
      // Not mapped to this relay. An UNMAPPED circle (no point recorded anywhere for it) falls to the
      // default; a circle mapped to a DIFFERENT relay must never register here — that is the leak.
      const mappedSomewhere = typeof circlesForPoint === 'function'
        && circleMappedAnywhere(circlesForPoint, circleId, relayUrl);
      ridesHere = !mappedSomewhere && isDefault;
    }
    if (!ridesHere) { out.skippedOffRelay.push(circleId); continue; }

    let address = null;
    try { address = await circleAddressFor(circleId); } catch { address = null; }
    if (!address) { out.noAddress.push(circleId); continue; }

    // No signer ⇒ the relay's challenge cannot be answered and the registration is refused there. Say
    // so HERE, where the circle id is known: the symptom otherwise is "messages to this circle time out",
    // several layers away from the cause.
    const sign = circleAddressSignerFor?.(circleId) ?? null;
    if (!sign) {
      console.warn(`[circle-address] no signer for ${circleId} — per-circle addressing is OFF for it; `
        + 'messages addressed to this circle will not arrive. Pass circleAddressSignerFor.');
    }

    try {
      const r = await transport.addAddress(address, { sign });
      (r?.ok ? out.registered : out.failed).push(circleId);
      if (!r?.ok) report(onError, new Error(r?.reason ?? 'bind-failed'), circleId);
    } catch (err) {
      out.failed.push(circleId);
      report(onError, err, circleId);
    }
    // …and where it moved from at the last re-key: a member who was away through it still writes there
    let former = [];
    try { former = typeof formerAddressesFor === 'function' ? (formerAddressesFor(circleId) ?? []) : []; } catch { former = []; }
    for (const b of Array.isArray(former) ? former : []) {
      if (!b || typeof b.address !== 'string' || !b.address || b.address === address || typeof b.sign !== 'function') continue;
      try {
        const r = await transport.addAddress(b.address, { sign: b.sign });
        if (!r?.ok) report(onError, new Error(r?.reason ?? 'bind-failed'), circleId);
      } catch (err) { report(onError, err, circleId); }
    }
  }
  // The person's own address(es) beside the per-circle ones — the current person key (2026-09-16), which the
  // enrolling device speaks as before any per-circle address of it is known. Same proof contract.
  for (const b of Array.isArray(alsoAddresses) ? alsoAddresses : []) {
    if (!b || typeof b.address !== 'string' || !b.address || typeof b.sign !== 'function') continue;
    try {
      const r = await transport.addAddress(b.address, { sign: b.sign });
      (r?.ok ? out.registered : out.failed).push(b.address);
      if (!r?.ok) report(onError, new Error(r?.reason ?? 'bind-failed'), b.address);
    } catch (err) { out.failed.push(b.address); report(onError, err, b.address); }
  }
  return out;
}

/**
 * The relays a circle rides: its own recorded points, else — a circle with no point of its own yet (made before the
 * device's relay answered, on no invite) — the relays the device is on, the same rule its address registers by
 * (`defaultRelayUrl`: an unmapped circle lands on the relay the device connects to). A persona's socket is opened on
 * these; reading the recorded points alone left a persona's new circle on no relay, and its invite answered nobody.
 * @param {string[]|null|undefined} recorded   the circle's recorded points (`circlePointsFor`)
 * @param {Array<{url?: string}>} sockets      the device's own relay sockets
 * @returns {string[]}
 */
export function ridesPoints(recorded, sockets = []) {
  const own = Array.isArray(recorded) ? recorded.filter((u) => typeof u === 'string' && u) : [];
  if (own.length) return own;
  return [...new Set((Array.isArray(sockets) ? sockets : []).map((r) => r?.url).filter((u) => typeof u === 'string' && u))];
}

/**
 * Register this device's per-circle addresses on EVERY relay it is on (2026-09-08) — the primary and the
 * relays its circles ride — each scoped by `registerCircleAddresses`, so a relay still learns only its own
 * circles. One loop shared by both shells; the shell passes what it holds and paints nothing.
 *
 * @param {object} a
 * @param {Array<{url: string, primary?: boolean, port: object}>} a.relays   `agent.relays.list()`
 * @param {string|null} [a.defaultRelayUrl]  the deployment default (unmapped circles register there alone);
 *   absent ⇒ the primary entry's url
 * @returns {Promise<Array<{relayUrl: string} & Awaited<ReturnType<typeof registerCircleAddresses>>>>}
 */
export async function registerCircleAddressesOnRelays({ relays = [], defaultRelayUrl = null, relaysOf = null, alsoAddressesOf = null, ...rest } = {}) {
  const list = Array.isArray(relays) ? relays.filter((r) => r && typeof r.url === 'string' && r.url) : [];
  const fallback = defaultRelayUrl ?? list.find((r) => r.primary)?.url ?? list[0]?.url ?? null;
  const out = [];
  // EACH SELF ON ITS OWN SOCKETS (a device that is several people): `relaysOf(circleId)` names the sockets of the self
  // that circle belongs to — a persona's circle registers only on the persona's sockets, so the relay never sees one
  // socket holding two selves' addresses. Absent → every circle on `relays`, as always.
  if (typeof relaysOf === 'function') {
    const { circleIds = [], alsoAddresses = [], ...restNoIds } = rest;
    const groups = new Map();   // socket-set key → { relays, circleIds }
    for (const cid of circleIds) {
      let own = null;
      try { own = relaysOf(cid); } catch { own = null; }
      const rs = Array.isArray(own) ? own.filter((r) => r && typeof r.url === 'string' && r.url) : null;
      const key = rs ? rs.map((r) => `${r.url}@${r.identity ?? ''}`).join('|') : '';
      if (!groups.has(key)) groups.set(key, { relays: rs ?? list, circleIds: [], selfDefault: !rs });
      groups.get(key).circleIds.push(cid);
    }
    if (!groups.has('')) groups.set('', { relays: list, circleIds: [], selfDefault: true });   // the default's person address
    for (const g of groups.values()) {
      // the person address beside the circles: the default's on the default's sockets, a persona's on its own
      let also = g.selfDefault ? alsoAddresses : [];
      if (!g.selfDefault && typeof alsoAddressesOf === 'function' && g.circleIds.length) {
        try { also = alsoAddressesOf(g.circleIds[0]) ?? []; } catch { also = []; }
      }
      for (const r of g.relays) {
        const result = await registerCircleAddresses({ ...restNoIds, circleIds: g.circleIds, alsoAddresses: also, transport: r.port, relayUrl: r.url, defaultRelayUrl: fallback });
        out.push({ relayUrl: r.url, ...(r.identity ? { identity: r.identity } : {}), ...result });
      }
    }
    return out;
  }
  for (const r of list) {
    const result = await registerCircleAddresses({ ...rest, transport: r.port, relayUrl: r.url, defaultRelayUrl: fallback });
    out.push({ relayUrl: r.url, ...result });
  }
  return out;
}

/**
 * Unregister the addresses of circles that no longer ride this relay — the other half of J-R4: a relay you
 * moved a circle away from stops receiving its registrations, and learns nothing about where it went.
 */
export async function unregisterCircleAddresses({ transport, circleIds = [], circleAddressFor } = {}) {
  const removed = [];
  if (typeof transport?.removeAddress !== 'function' || typeof circleAddressFor !== 'function') return { removed };
  for (const circleId of circleIds) {
    let address = null;
    try { address = await circleAddressFor(circleId); } catch { address = null; }
    if (!address) continue;
    try { transport.removeAddress(address); removed.push(circleId); } catch { /* best-effort */ }
  }
  return { removed };
}

/** The leave half over every relay the device is on (2026-09-08): a left circle's address goes off each. */
export async function unregisterCircleAddressesOnRelays({ relays = [], relaysOf = null, ...rest } = {}) {
  const out = [];
  // a persona's circle comes off the persona's own sockets (where it was registered), never the default's
  const own = typeof relaysOf === 'function' && (rest.circleIds ?? []).length === 1 ? (() => { try { return relaysOf(rest.circleIds[0]); } catch { return null; } })() : null;
  for (const r of (Array.isArray(own) ? own : (Array.isArray(relays) ? relays : []))) {
    if (!r?.port) continue;
    out.push({ relayUrl: r.url, ...(await unregisterCircleAddresses({ ...rest, transport: r.port })) });
  }
  return out;
}

/** Is this circle mapped to any OTHER RELAY? (A helper the scoping rule reads; never throws.) */
function circleMappedAnywhere(circlesForPoint, circleId, exceptUrl) {
  // The points store answers per-url; without a reverse index we ask the store's OWN reverse view when it
  // has one. `circlesForPoint.pointsFor` is duck-typed: hosts pass `(url) => store.circlesFor(url)` plus,
  // optionally, `.pointsFor = (cid) => store.pointsFor(cid)` on the same function.
  const pointsFor = circlesForPoint?.pointsFor;
  if (typeof pointsFor !== 'function') return false;   // no reverse view ⇒ treat as unmapped (register on default)
  try {
    return (pointsFor(circleId) ?? [])
      // RELAY points only (2026-07-30). The question this answers is "does this circle live on a
      // different relay", and a pod is not a relay — it carries no socket and no address registration.
      // Counting one made a pod-backed circle look mapped elsewhere, so its per-circle address registered
      // NOWHERE: it was skipped here as off-relay, and the pod cannot take a registration either. Found
      // walking S4's pod set, where J-NP1 succeeding is precisely what triggered it — recording the pod
      // point is what made the circle look mapped away.
      //
      // A bare-string entry has no kind and is treated as a relay, which is the pre-existing behaviour
      // for hosts that pass a simpler reverse view.
      .filter((p) => (typeof p === 'string' ? true : p?.kind !== POINT_KIND.POD))
      .some((p) => (p?.url ?? p) !== exceptUrl);
  } catch { return false; }
}

function report(onError, err, circleId) {
  try { onError?.(err, circleId); } catch { /* diagnostics only */ }
}
