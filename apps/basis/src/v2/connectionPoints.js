import { storageName } from './storageRegister.js';   // every storage name from the one register
/**
 * basis v2 — connection points (Nearby step I, §7).
 *
 * Today a relay is one URL in the vault (`/set-relay`), there is no list, and removing one is not something
 * a person can do — they can only overwrite it. This turns that into a surface.
 *
 * ── Why "connection point" and not "relay" ───────────────────────────────────────────────────────────────
 * A relay is an implementation detail. What it *does for you* is keep a circle reachable when nobody is on
 * your Wi-Fi, and the name should say that — because the only question anyone actually asks about one is
 * **"if I remove this, what breaks?"** So the model is built around answering that question rather than
 * around listing servers.
 *
 * ── The four rules from §7 ───────────────────────────────────────────────────────────────────────────────
 *
 *   1. **Joining populates it.** The invite carries the circle's endpoint and redeeming adds it. You never
 *      hand-configure a relay in order to join something — that is the step that loses people.
 *   2. **The mapping is shown BOTH ways** — which circles ride a point, and which points a circle has.
 *      One direction alone cannot answer the removal question.
 *   3. **Removal is honest.** It names the circles that lose reachability instead of silently degrading
 *      them. A circle with a second point is inconvenienced; a circle with none is cut off, and those are
 *      not the same event.
 *   4. **The circle SUGGESTS, the device DECIDES.** A circle can propose an endpoint; it cannot install one.
 *      Same shape as the disclosure ceiling/floor — the suggestion is recorded, the adoption is a choice.
 *
 * ── One is live; the rest are standby ────────────────────────────────────────────────────────────────────
 * Found while wiring this up: the substrate connects to **one relay at a time** (`sa.relay.connect({relayUrl})`).
 * A list that showed five points as though all were carrying traffic would be a lie, so the store tracks
 * which one is ACTIVE and the renderers say so. The others are real — adopted, known, and a genuine
 * fallback if the active one goes — they are just not carrying anything right now.
 *
 * This is why `impactOfRemoving` still counts a standby point as "still reachable": switching to it is a
 * reconnect, not a re-join. But removing the ACTIVE one is a different event, and the report says that too.
 */
import { reportNotReadable } from '@onderling/local-store';
import { relayAddressRefusal, isHomeNetworkHost } from '@onderling/core';
import { jsonKv } from './localStoreSeal.js';

/** How a point came to be here. Kept because "I added this" and "a circle brought this" read differently. */
export const POINT_SOURCE = Object.freeze({ JOIN: 'join', MANUAL: 'manual', SUGGESTED: 'suggested', CONTACT: 'contact' });

/**
 * What KIND of connection point (2026-07-28, the NKN+pod circle).
 *
 * A `relay` is a websocket endpoint the transport connects to. A `pod` is a circle's shared store — the
 * approved exception to "NKN stays contact-to-contact": everyone reaches the admin over NKN for the join,
 * and from then on the POD is how the circle stays reachable. It belongs in this list because the list
 * answers "if I remove this, what breaks?", and for a pod-backed circle the pod IS the answer — a circle
 * with no relay would otherwise have nothing to point at (journey J-NP1/J-NP6).
 *
 * The two kinds differ in one visible way: exactly one RELAY is live at a time (a socket), while a pod is
 * simply used whenever the circle syncs — so the renderers show active/standby for relays only. Claiming a
 * pod was "standby" would be the same lie in the other direction.
 */
export const POINT_KIND = Object.freeze({ RELAY: 'relay', POD: 'pod' });

/** Provenance → locale key. Shared, so web and mobile cannot describe the same point differently. */
export const POINT_SOURCE_LABELS = Object.freeze({
  join:      'circle.nearbyScreen.point_from_join',
  manual:    'circle.nearbyScreen.point_from_manual',
  suggested: 'circle.nearbyScreen.point_suggested',
  contact:   'circle.nearbyScreen.point_from_contact',
});

/** Status → locale key. Shared, so web and mobile cannot describe the same point differently. */
export const POINT_STATUS_LABELS = Object.freeze({
  pod:       'circle.nearbyScreen.point_kind_pod',
  primary:   'circle.nearbyScreen.point_primary',
  connected: 'circle.nearbyScreen.point_connected',
  offline:   'circle.nearbyScreen.point_offline',
});

/**
 * THE POINTS A CIRCLE RIDES NOW: its self's relay sockets (`relaysOf(circleId)`, a persona's own), else the device's
 * live list (`relays`, the default self's). The one answer the recovery file, the pod's registry copy and the points
 * screen read, so a point added by hand after a circle was made counts the same everywhere.
 * @returns {string[]} urls
 */
export function riddenRelayUrls(circleId, { relays = [], relaysOf = null } = {}) {
  let list = null;
  try { list = typeof relaysOf === 'function' ? relaysOf(circleId) : null; } catch { list = null; }
  // a relay held only for a contact whose card named it (the live list's `contactOnly`) carries no circle: left out
  return (list ?? relays ?? []).filter((r) => r?.contactOnly !== true).map((r) => (typeof r === 'string' ? r : r?.url)).filter((u) => typeof u === 'string' && u);
}

/**
 * The points as the screen shows them: each point's circles are the ones recorded on it (a join) AND every circle that
 * rides it now (`riddenRelayUrls`). Without the second half a circle made on a point added by hand read "No circle uses
 * this yet". Pure; `points` as `list()` gives them.
 */
export function withRiddenCircles(points, { circleIds = [], relays = [], relaysOf = null } = {}) {
  const riding = new Map(circleIds.map((c) => [c, new Set(riddenRelayUrls(c, { relays, relaysOf }))]));
  return (points ?? []).map((p) => ({
    ...p,
    circles: [...new Set([...(p.circles ?? []), ...circleIds.filter((c) => riding.get(c)?.has(p.url))])],
  }));
}

/**
 * Build the connection-point store.
 *
 * Pure and injectable: `load`/`save` are the host's persistence, so the same model runs on web and mobile
 * and in tests with no storage at all.
 *
 * @param {object} [deps]
 * @param {object} [deps.initial]   `{ [url]: {source, addedAt, circles: string[], adopted} }`
 * @param {(state: object) => any} [deps.save]
 * @param {() => number} [deps.now]
 */
export function createConnectionPoints({ initial = {}, save = null, now = () => Date.now(), activeUrl = null } = {}) {
  let active = typeof activeUrl === 'string' ? activeUrl : null;
  /** url → { url, source, addedAt, circles: Set<string>, adopted: boolean } */
  const points = new Map();

  for (const [url, rec] of Object.entries(initial ?? {})) {
    const kind = rec?.kind === POINT_KIND.POD ? POINT_KIND.POD : POINT_KIND.RELAY;
    if (!isUrl(url, kind)) continue;
    points.set(url, {
      url,
      kind,
      source: rec?.source ?? POINT_SOURCE.MANUAL,
      addedAt: typeof rec?.addedAt === 'number' ? rec.addedAt : now(),
      circles: new Set(Array.isArray(rec?.circles) ? rec.circles.filter(Boolean) : []),
      // A suggested point is listed but not used until adopted — rule 4.
      adopted: rec?.adopted !== false,
    });
  }

  const watchers = new Set();
  const snapshot = () => Object.fromEntries([...points.values()].map((p) => [p.url, {
    url: p.url, kind: p.kind, source: p.source, addedAt: p.addedAt, circles: [...p.circles], adopted: p.adopted,
  }]));

  function commit() {
    const state = snapshot();
    try { save?.(state); } catch { /* persistence is best-effort; the list still works this session */ }
    for (const w of watchers) { try { w(list()); } catch { /* one bad watcher */ } }
    return state;
  }

  function upsert(url, { source, circleId = null, adopted = true, kind = POINT_KIND.RELAY }) {
    const existing = points.get(url);
    if (existing) {
      if (circleId) existing.circles.add(circleId);
      // An explicit adoption sticks; it never silently reverts to "suggested".
      if (adopted) existing.adopted = true;
      return existing;
    }
    const rec = { url, kind, source, addedAt: now(), circles: new Set(circleId ? [circleId] : []), adopted };
    points.set(url, rec);
    return rec;
  }

  /** Every point, newest first, with the circles that ride it. */
  function list() {
    return [...points.values()]
      .sort((a, b) => b.addedAt - a.addedAt)
      .map((p) => ({
        url: p.url, kind: p.kind, source: p.source, addedAt: p.addedAt, adopted: p.adopted,
        circles: [...p.circles],
        // Exactly one RELAY is connected at a time; a pod has no socket to be "active" on, so the flag is
        // relay-only and renderers skip the active/standby line for pods.
        active: p.kind === POINT_KIND.RELAY && p.url === active,
      }));
  }

  return {
    list,
    snapshot,

    /** Which point is currently connected, if any. */
    activeUrl: () => active,

    /**
     * Record which point the transport is actually connected to.
     *
     * The store does not connect anything — it describes. The host owns the connection and tells the store,
     * so the list can never claim a point is live when the transport disagrees.
     */
    setActive(url) {
      // Relay-only: "active" is a socket fact, and a pod has no socket. Setting a pod active would make
      // the list claim a connection the transport does not have.
      active = url && points.get(url)?.kind === POINT_KIND.RELAY ? url : null;
      commit();
      return active;
    },

    /** Rule 2, one direction: which points does this circle have? */
    pointsFor(circleId) {
      return list().filter((p) => p.circles.includes(circleId));
    },

    /** Rule 2, the other direction: which circles ride this point? */
    circlesFor(url) {
      return [...(points.get(url)?.circles ?? [])];
    },

    /**
     * Rule 1 — redeeming an invite adds the circle's endpoint automatically.
     * Adopted on arrival: you chose to join, and joining is the consent.
     */
    addFromJoin(url, circleId, { kind = POINT_KIND.RELAY } = {}) {
      if (!isUrl(url, kind) || !circleId) return { ok: false, reason: 'invalid' };
      upsert(url, { source: POINT_SOURCE.JOIN, circleId, adopted: true, kind });
      commit();
      return { ok: true };
    },

    /**
     * A pod-backed circle's store, as its connection point (the NKN+pod circle, approved 2026-07-28).
     * Sugar over `addFromJoin` so the call site reads as what it is.
     */
    addPodPoint(podUrl, circleId) {
      return this.addFromJoin(podUrl, circleId, { kind: POINT_KIND.POD });
    },

    /**
     * A point a scanned contact card brought, adopted by a device that had no relay of its own
     * (`adoptInheritedPoint`): scanning the card is the consent, as joining is for an invite's point.
     */
    addFromContact(url) {
      if (!isUrl(url)) return { ok: false, reason: relayRefusalReason(url) };
      upsert(url, { source: POINT_SOURCE.CONTACT, adopted: true });
      commit();
      return { ok: true };
    },

    /** A point the user typed in themselves. */
    addManually(url) {
      if (!isUrl(url)) return { ok: false, reason: relayRefusalReason(url) };
      upsert(url, { source: POINT_SOURCE.MANUAL, adopted: true });
      commit();
      return { ok: true };
    },

    /**
     * Rule 4 — a circle SUGGESTS a point. It is recorded and listed, and it is NOT used until adopted.
     *
     * This is the difference between a circle telling you where it can be reached and a circle changing
     * how your device connects. The first is information; the second would be a circle reconfiguring a
     * device it does not own.
     */
    suggest(url, circleId) {
      if (!isUrl(url) || !circleId) return { ok: false, reason: 'invalid' };
      const existing = points.get(url);
      if (existing) { existing.circles.add(circleId); commit(); return { ok: true, alreadyKnown: true }; }
      upsert(url, { source: POINT_SOURCE.SUGGESTED, circleId, adopted: false });
      commit();
      return { ok: true, alreadyKnown: false };
    },

    /** Adopt a suggestion — the device deciding. */
    adopt(url) {
      const rec = points.get(url);
      if (!rec) return { ok: false, reason: 'unknown-point' };
      rec.adopted = true;
      commit();
      return { ok: true };
    },

    /**
     * Rule 3 — what removing this point would cost, WITHOUT removing it.
     *
     * The distinction is the whole point: a circle that has another adopted point is inconvenienced; a
     * circle left with none is cut off. Presenting those as one list of "affected circles" is how a user
     * clicks through a warning that mattered.
     *
     * ONE SOURCE WITH THE "CARRIES:" LINE (L1405): a screen passes the points AS IT SHOWS THEM (`withRiddenCircles`), so
     * the warning counts the circles riding a point now and not only those recorded at a join. A point added by hand
     * records none: read from the records alone, the warning was silent under a line naming four circles. Without
     * `shown` (the `remove` report, a test of the records) the store's own list answers.
     *
     * @param {string} url
     * @param {Array<{url: string, circles?: string[], adopted?: boolean}>} [shown]  the points as the screen shows them
     * @returns {{known: boolean, circles: string[], losesReachability: string[], stillReachable: string[]}}
     */
    impactOfRemoving(url, shown = null) {
      if (!points.has(url)) return { known: false, circles: [], losesReachability: [], stillReachable: [] };
      const rows = Array.isArray(shown) ? shown : list();
      const circles = [...(rows.find((p) => p?.url === url)?.circles ?? [])];
      const losesReachability = [];
      const stillReachable = [];
      for (const circleId of circles) {
        const others = rows.filter((p) => p?.url !== url && p?.adopted !== false && (p?.circles ?? []).includes(circleId));
        (others.length ? stillReachable : losesReachability).push(circleId);
      }
      return {
        known: true, circles, losesReachability, stillReachable,
        // Removing the live point drops the connection until another is chosen — a different event from
        // removing a standby, even when no circle ends up cut off.
        wasActive: url === active,
      };
    },

    /**
     * Remove a point. Returns the same impact report, so a caller that skipped the preview still gets the
     * truth back rather than a bare success.
     */
    remove(url) {
      const impact = this.impactOfRemoving(url);
      if (!impact.known) return { ok: false, reason: 'unknown-point', ...impact };
      points.delete(url);
      if (active === url) active = null;
      commit();
      return { ok: true, ...impact };
    },

    /** Watch the list; returns an unsubscribe. */
    subscribe(fn) {
      if (typeof fn !== 'function') return () => {};
      watchers.add(fn);
      return () => watchers.delete(fn);
    },
  };
}

/**
 * Is this a usable POD url? — **the one rule**, exported because three places had their own (2026-07-30).
 *
 * They disagreed, and the disagreement was not academic. Walking S4's pod set against a real Community
 * Solid Server found: `circleRealPod.podRootFromWebid` accepts `http://` (with a unit test naming
 * `http://localhost:3000/...`), while the invite builder and this store both demanded `https://`. So a
 * circle could be created on a local pod, stored happily, and then have its pod url silently dropped from
 * its own invite — while the invite went on claiming `podBacked: true`. The joiner was told a pod host
 * could see them and never told which pod.
 *
 * The rule now: **https anywhere, or http on loopback.** That is not a loosening for its own sake — it is
 * the same line browsers draw for secure contexts, and it matches what this product already does one
 * layer down, where a relay point accepts plaintext `ws://`. A pod you are running on your own machine is
 * not a downgrade; a pod reached in cleartext across a network is.
 */
export function isPodUrl(url) {
  if (typeof url !== 'string') return false;
  const u = url.trim();
  if (/^https:\/\/\S+$/.test(u)) return true;
  // Loopback only — never a LAN address. `http://192.168.x.x` crosses a wire someone else can read, and
  // the fact that it is "local" to you is not a property the pod's contents care about.
  return /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/\S*)?$/.test(u);
}

/**
 * A RELAY point is a websocket endpoint; a POD point is a pod root — see `isPodUrl`.
 * Anything else is a typo, not a point.
 */
function isUrl(url, kind = POINT_KIND.RELAY) {
  if (typeof url !== 'string') return false;
  return kind === POINT_KIND.POD
    ? isPodUrl(url)
    : isRelayUrl(url);
}

/**
 * A relay address the app may use: wss anywhere, plain ws only to the own machine or network (`relayAddressRefusal`,
 * the rule the relay transport itself holds). The one test every place that takes a relay address uses.
 * @param {unknown} url
 */
export function isRelayUrl(url) {
  return relayAddressRefusal(url) === null;
}

/**
 * A POINT THAT ARRIVED BY SOMEONE ELSE'S HAND (a contact card) AND NAMES THE OWN MACHINE OR NETWORK IS LEFT OUT, unless
 * this device already rides that point as its own. A card is written by its sender: without this a stranger's card made
 * the device open a socket to its own machine, its router or a neighbour's box at the first message. A point the person
 * set herself, or took up, is ridden and so stays hers to use, whoever names it. Any scheme: `wss` to a home address is
 * a home address.
 *
 * `mayBeLocal` is the boot option of a test host, whose every relay is on this machine (`cardPointsMayBeLocal`: the test
 * harness and the journey server; never a shell build).
 *
 * @param {unknown} url
 * @param {object} [a]
 * @param {string[]} [a.ridden]      the relays this device rides as its own (never one held for a contact only)
 * @param {boolean} [a.mayBeLocal]
 * @param {(x: string, y: string) => boolean} [a.same]   how two spellings of one point compare (the agent's `samePoint`)
 * @returns {boolean}
 */
export function cardPointLeftOut(url, { ridden = [], mayBeLocal = false, same = (x, y) => x === y } = {}) {
  if (mayBeLocal === true || typeof url !== 'string') return false;
  let host = null;
  try { host = new URL(url.trim()).host; } catch { return false; }   // not an address at all: the caller's own test says so
  if (!isHomeNetworkHost(host)) return false;
  return !(Array.isArray(ridden) ? ridden : []).some((r) => typeof r === 'string' && same(r, url));
}

/**
 * THE CARD'S POINT AS THE ADD-CONTACT SCREEN NAMES IT, before the contact is added: the point the first message will
 * take (the first of the card's points the send's scope keeps, `contactRelayScope`), and what it is to this device:
 *   - `known`:  this device rides it already; it is only named;
 *   - `new`:    it is dialled right after the add (the check that the card works) and then sees this device's chat
 *               address and IP address; adding the contact is the approval;
 *   - `local`:  the card names only an address on the own machine or network: left out (`cardPointLeftOut`) unless the
 *               person chooses it for this contact;
 *   - `chosen`: such a point, chosen by the person for THIS contact only (`chosen`): it serves that contact and nothing
 *               else of hers (Frits 2026-12-27: a stranger's point serves that one contact only).
 * `null`: the card names no relay at all. `host` is what a screen shows (never the whole url).
 *
 * @param {object} a
 * @param {string[]} [a.points]   the card's relays
 * @param {string[]} [a.ridden]   the relays this device rides as its own
 * @param {string[]} [a.chosen]   the card's local points the person chose for this contact
 * @param {boolean} [a.cardPointsMayBeLocal]
 * @param {(x: string, y: string) => boolean} [a.same]
 * @returns {null | {url: string, host: string, state: 'known'|'new'|'local'|'chosen'}}
 */
export function cardPointOnAddSheet({ points = [], ridden = [], chosen = [], cardPointsMayBeLocal = false, same = (x, y) => x === y } = {}) {
  const relays = (Array.isArray(points) ? points : []).filter((u) => isRelayUrl(u));
  if (!relays.length) return null;
  const hostOf = (u) => { try { return new URL(u.trim()).host; } catch { return u; } };
  const rides = (u) => (Array.isArray(ridden) ? ridden : []).some((r) => typeof r === 'string' && same(r, u));
  const leftOut = (u) => cardPointLeftOut(u, { ridden, mayBeLocal: cardPointsMayBeLocal, same });
  const isChosen = (u) => (Array.isArray(chosen) ? chosen : []).some((c) => typeof c === 'string' && same(c, u));
  const usable = relays.find((u) => !leftOut(u) || isChosen(u));
  if (!usable) return { url: relays[0], host: hostOf(relays[0]), state: 'local' };
  return { url: usable, host: hostOf(usable), state: leftOut(usable) ? 'chosen' : (rides(usable) ? 'known' : 'new') };
}

/** Why a relay address was not taken, as `addManually` / `addFromContact` report it. */
function relayRefusalReason(url) {
  return relayAddressRefusal(url) === 'plain-on-public-host' ? 'plain-ws-public' : 'invalid-url';
}

/** The words for a point the person typed that was not taken (both shells show this key). */
export function pointAddErrorKey(reason) {
  return reason === 'plain-ws-public' ? 'circle.nearbyScreen.point_add_plain_ws' : 'circle.nearbyScreen.point_add_invalid';
}

/**
 * Rule 1, applied to a JOIN — record the joined circle's connection point(s) from what the invite
 * carried: its pod (`podBacked`+`podUrl`) and/or its relay (`relayUrl`). One helper so web and mobile
 * record identically (invariants #1/#2). Best-effort by design: the list is a convenience — a malformed
 * or missing url adds nothing and must never break a join. Returns which kinds were recorded.
 *
 * @param {object} a
 * @param {object} a.store     a `createConnectionPoints` store.
 * @param {object} a.invite    the DECODED invite (`podBacked`/`podUrl`/`relayUrl` are the fields read).
 * @param {string} a.circleId  the joined circle.
 * @returns {{recorded: Array<'pod'|'relay'>}}
 */
export function recordJoinedCirclePoints({ store, invite, circleId } = {}) {
  const recorded = [];
  if (!store || !invite || !circleId) return { recorded };
  if (invite.podBacked === true && typeof invite.podUrl === 'string') {
    try { if (store.addPodPoint(invite.podUrl, circleId)?.ok) recorded.push('pod'); } catch { /* best-effort */ }
  }
  if (typeof invite.relayUrl === 'string') {
    try { if (store.addFromJoin(invite.relayUrl, circleId)?.ok) recorded.push('relay'); } catch { /* best-effort */ }
  }
  return { recorded };
}

/**
 * A CIRCLE MADE ON THIS DEVICE IS RECORDED ON THE RELAY IT RIDES, the way a joined one is (`addFromJoin`): the relay
 * its invites will name (`inviteRelayUrl`: the relay this device knows), so the founder holds the circle on the same
 * point as everyone who joins it. Without the record the founder's sends to the circle and to its members named no
 * route. A device that knows no relay records nothing (the circle rides NKN until it has one).
 *
 * @param {object} a
 * @param {object} a.store     a `createConnectionPoints` store
 * @param {string} a.circleId  the circle just made
 * @param {string|null} [a.saved]  the relay setting, as `knownRelayUrl` reads it
 * @param {string|null} [a.arg]    the build or boot argument
 * @returns {{recorded: Array<'relay'>}}
 */
export function recordMadeCirclePoints({ store, circleId, saved = null, arg = null } = {}) {
  const recorded = [];
  if (!store || !circleId) return { recorded };
  let url = null;
  try { url = inviteRelayUrl({ circleId, pointsFor: (id) => store.pointsFor(id), saved, arg, list: store.list() }); } catch { url = null; }
  if (url) { try { if (store.addFromJoin(url, circleId)?.ok) recorded.push('relay'); } catch { /* best-effort */ } }
  return { recorded };
}

/**
 * THE RELAYS A CIRCLE IS RECORDED ON, from the points list (`store.list()`): what a send to the circle, or to a person
 * known from it, is scoped to (the agent's `circlePointsFor`). Pods are not relays; a point the person did not adopt
 * carries nothing. The one filter web, the phone and the test harness read.
 *
 * @param {Array<object>} list
 * @param {string} circleId
 * @returns {string[]}
 */
export function circleRelayUrls(list, circleId) {
  return (Array.isArray(list) ? list : [])
    .filter((p) => p?.kind !== POINT_KIND.POD && p?.adopted !== false && Array.isArray(p?.circles) && p.circles.includes(circleId))
    .map((p) => p.url);
}

/**
 * Which relay to connect to at BOOT — the point that closes the reachability hole.
 *
 * A device was only on a circle's relay *while joining it*: the join dials the endpoint the invite names
 * (`endpointToDialForInvite`) and deliberately does not persist it, so joining cannot silently rewrite a
 * relay someone chose. The consequence, observed running the first message round-trip on hardware
 * (2026-07-30): after a restart the device was on no relay, its per-circle addresses were registered
 * nowhere, and every message addressed to it timed out. The connection point was recorded the whole time
 * — nothing reconnected to it.
 *
 * So the boot path now says what the routing scope already says for circles: **unconfigured means the
 * default, never nowhere.** The order is the only interesting part:
 *
 *   1. an explicit stored preference — a person who chose a relay keeps it, always;
 *   2. else the ACTIVE point, if one was live when we last shut down;
 *   3. else the newest adopted RELAY point — in practice the relay of the circle joined most recently,
 *      which is the one a returning user is most likely to want to be reachable in.
 *
 * Never a pod (it has no socket) and never a merely SUGGESTED point — rule 4 says a circle may propose an
 * endpoint and only the device adopts one. Inferring adoption from a boot would take that decision away.
 *
 * @param {object} a
 * @param {string|null} [a.stored]  the persisted relay preference, if any
 * @param {Array<object>} [a.list]  `store.list()` — newest first, carrying `kind`/`adopted`/`active`
 * @returns {string|null}
 */
export function bootRelayUrl({ stored = null, list = [] } = {}) {
  const explicit = typeof stored === 'string' ? stored.trim() : '';
  if (explicit) return explicit;
  const points = Array.isArray(list) ? list : [];
  const usable = points.filter((p) => p?.kind !== POINT_KIND.POD && p?.adopted !== false && isUrl(p?.url, POINT_KIND.RELAY));
  const active = usable.find((p) => p?.active === true);
  if (active) return active.url;
  return usable[0]?.url ?? null;      // `list()` is newest first
}

/**
 * What a point IS right now, for a renderer to label (2026-09-08).
 *
 * Until today a device held one relay socket, so the list said "Nu in gebruik" for one point and "Reserve"
 * for the rest. That is no longer true: a device is on its own relay AND on every relay its circles ride,
 * all at once, so "Reserve" described a point that was carrying traffic. The truth now has three shapes —
 * your own relay, another one you are also connected to, and one you are not connected to — and the LIVE
 * list from the agent is what decides, never the store, which only remembers.
 *
 * @param {object} point                 a row from `list()`
 * @param {Array<{url: string, primary?: boolean, connected?: boolean}>} [relays]  `agent.relays.list()`
 * @param {{ agentUp?: boolean }} [o]    is the agent up? An empty live list from an agent that IS up means
 *   "no socket", and says so; the memory fallback below is only for a panel opened before the agent exists.
 * @returns {'pod'|'primary'|'connected'|'offline'}
 */
export function pointStatus(point, relays = [], { agentUp = false } = {}) {
  if (point?.kind === POINT_KIND.POD) return 'pod';
  const live = (Array.isArray(relays) ? relays : []).find((r) => r?.url === point?.url);
  if (live) return live.connected === false ? 'offline' : (live.primary ? 'primary' : 'connected');
  // No live list at all and no agent yet (the panel opened before it came up): fall back to what the store
  // remembers about the primary. With the agent up, an empty list is the truth — nothing is connected
  // (2026-09-18: the relay was never dialled, and this fallback read as "Nu in gebruik"). Everything else is
  // honestly "not connected".
  return !agentUp && relays?.length === 0 && point?.active ? 'primary' : 'offline';
}

/**
 * The relays a set of circles ride, as one list (2026-09-08) — the union, newest circle first, deduplicated,
 * pods dropped. This is what turns "which circles do I share with this person" into "which relays can reach
 * them": they are in those circles, so their device dialled those relays, so that is where they are.
 *
 * @param {string[]} circleIds
 * @param {(circleId: string) => Array<{url: string, kind?: string, adopted?: boolean}>} pointsFor
 * @returns {string[]}
 */
export function relayUrlsForCircles(circleIds, pointsFor) {
  if (!Array.isArray(circleIds) || typeof pointsFor !== 'function') return [];
  const out = [];
  for (const circleId of circleIds) {
    let points = [];
    try { points = pointsFor(circleId) ?? []; } catch { points = []; }
    for (const p of points) {
      const url = typeof p === 'string' ? p : p?.url;
      const kind = typeof p === 'string' ? POINT_KIND.RELAY : (p?.kind ?? POINT_KIND.RELAY);
      if (!url || kind === POINT_KIND.POD || p?.adopted === false) continue;
      if (!out.includes(url)) out.push(url);
    }
  }
  return out;
}

/**
 * The relays to send to a PERSON over, or `null` when we cannot say (2026-09-08).
 *
 * A message with no circle — a direct message, a receipt — used to go over whatever relay this device
 * happened to be on. With one relay that was the only option; with several it was a guess, and a wrong one
 * for anyone I know from a kring that rides someone else's relay.
 *
 * What I do know is which kringen I share with them, and a kring names its relays. They are in those
 * kringen, so their device dialled those relays — so that is where they are. Sharing no kring, or sharing
 * only kringen with no recorded relay, means there is nothing to narrow to: `null`, and the caller sends as
 * it always did rather than inventing a route.
 *
 * And since 2026-09-13 the person may have SAID where they are: their contact card carries their
 * relay(s), kept on the contact as `points`. Those come FIRST — the person's own word about where to
 * find them beats an inference from a kring — and they are what makes two people who share no kring
 * reachable at all.
 *
 * @param {object} a
 * @param {string} a.to                                       the person's address
 * @param {(addr: string) => string[]} a.circlesForPeer       the kringen I share with them
 * @param {(circleId: string) => Array<object>} a.circlePointsFor   that kring's points
 * @param {string[]} [a.contactPoints]                        the points the person's own card named
 * @param {string[]} [a.ridden]                               the relays this device rides as its own
 * @param {string[]} [a.chosen]                               the card's local points the person chose for THIS contact
 * @param {boolean} [a.cardPointsMayBeLocal]                  a test host's boot option (`cardPointLeftOut`)
 * @param {(x: string, y: string) => boolean} [a.same]        how two spellings of one point compare
 * @returns {{points: string[]}|null}
 */
export function contactRelayScope({ to, circlesForPeer, circlePointsFor, contactPoints = [], ridden = [], chosen = [], cardPointsMayBeLocal = false, same } = {}) {
  if (typeof to !== 'string' || !to || typeof circlesForPeer !== 'function') return null;
  // the card's points are its sender's word: one naming the own machine or network is left out unless ridden already
  // (`cardPointLeftOut`) or chosen by the person for this contact on the add sheet (their row's `pointsChosen`); a
  // circle's points below are the person's own, she joined or made that circle
  const eq = same ?? ((x, y) => x === y);
  const isChosen = (u) => (Array.isArray(chosen) ? chosen : []).some((c) => typeof c === 'string' && eq(c, u));
  const points = (Array.isArray(contactPoints) ? contactPoints : [])
    .filter((u) => isUrl(u, POINT_KIND.RELAY) && (isChosen(u) || !cardPointLeftOut(u, { ridden, mayBeLocal: cardPointsMayBeLocal, ...(same ? { same } : {}) })));
  let circleIds = [];
  try { circleIds = circlesForPeer(to) ?? []; } catch { circleIds = []; }
  for (const url of relayUrlsForCircles(circleIds, (cid) => {
    try { return circlePointsFor?.(cid) ?? []; } catch { return []; }
  })) {
    if (!points.includes(url)) points.push(url);
  }
  return points.length ? { points } : null;
}

/**
 * EVERY relay a device dials at boot (2026-09-08): its own default first (`bootRelayUrl`), then each adopted
 * relay a circle it is in recorded from its invite. One socket per url. Before this a device was on ONE
 * relay: joining a circle on someone else's relay dialled it for the join and, at the next boot, `bootRelayUrl`
 * picked one url — so a person in two circles on two relays was reachable in only one of them.
 *
 * @param {object} [a]
 * @param {string|null} [a.stored]     the explicit relay setting
 * @param {Array<object>} [a.list]     `store.list()`
 * @returns {string[]}  unique, the primary first; `[]` when there is no relay at all
 */
export function bootRelayUrls({ stored = null, list = [] } = {}) {
  const primary = bootRelayUrl({ stored, list });
  const out = primary ? [primary] : [];
  for (const p of (Array.isArray(list) ? list : [])) {
    if (p?.kind === POINT_KIND.POD || p?.adopted === false || !isUrl(p?.url, POINT_KIND.RELAY)) continue;
    if (!out.includes(p.url)) out.push(p.url);
  }
  return out;
}

/**
 * The relay this device knows, from what it holds right now: the saved setting, else the build/boot argument, else a
 * relay a circle recorded — `bootRelayUrl`'s order. Null when it knows none (there is no default relay).
 *
 * @param {{ saved?: string|null, arg?: string|null, list?: Array<object> }} known
 * @returns {string|null}
 */
export function knownRelayUrl({ saved = null, arg = null, list = [] } = {}) {
  const given = [saved, arg].find((v) => typeof v === 'string' && v.trim()) ?? null;
  return bootRelayUrl({ stored: given, list });
}

/**
 * The relay an invite for this circle names: the relay the circle rides (its recorded point), else the relay this
 * device knows (`knownRelayUrl`: the saved setting, the build argument, else an adopted point, one added by hand too).
 * Null only when the device knows no relay at all: the invite then keeps NKN on (`circleInvite.js`).
 *
 * @param {{ circleId: string, pointsFor?: (id: string) => Array<object>, saved?: string|null, arg?: string|null, list?: Array<object> }} a
 * @returns {string|null}
 */
export function inviteRelayUrl({ circleId, pointsFor = null, saved = null, arg = null, list = [] } = {}) {
  let mapped = null;
  try {
    mapped = (typeof pointsFor === 'function' ? pointsFor(circleId) ?? [] : [])
      .find((p) => (p?.kind ?? POINT_KIND.RELAY) === POINT_KIND.RELAY && p?.adopted !== false && isUrl(p?.url, POINT_KIND.RELAY))?.url ?? null;
  } catch { mapped = null; }
  return mapped ?? knownRelayUrl({ saved, arg, list });
}

/**
 * HOW A POINT ADDED BY HAND IS TAKEN UP by the running device. With no relay yet (no saved setting, no primary socket)
 * it BECOMES the relay: through the shell's one set-relay path, which saves it, dials it as the primary and registers the
 * circle addresses on it. Added beside a primary only (`agent.addRelay`), a device that started without a relay keeps no
 * primary, so its circle addresses are never registered and a circle made or joined stays mute until a restart (phone
 * walk 2026-12-05). With a relay already, it is added beside it, and the shell registers the circle addresses again.
 *
 * @param {{ saved?: string|null, primaryUrl?: string|null }} a
 * @returns {'set-relay'|'add'}
 */
export function handAddedPointRoute({ saved = null, primaryUrl = null } = {}) {
  const has = (v) => typeof v === 'string' && !!v.trim();
  return has(saved) || has(primaryUrl) ? 'add' : 'set-relay';
}

/**
 * TAKE A POINT UP on the running device, the one way for every door that brings one: a point added by hand, and the
 * point a restore's file (or an enrol offer) names for a circle. With no relay yet it BECOMES the relay (the shell's
 * set-relay: saved, dialled as the primary, the circle addresses registered on it); beside a relay it is added and the
 * circle addresses are registered again (`handAddedPointRoute`). A door that brings it for a circle records it on the
 * points list as that circle's (`points.addFromJoin`), so the points screen names it. Before this, a restore added the
 * file's point beside nothing: no primary, the circle addresses never registered ("address-not-held"), the points
 * screen empty, while the socket counted as a connection point (phone walk 2026-12-05).
 *
 * @param {string} url
 * @param {object} a
 * @param {string|null} [a.circleId]   the circle the door brings it for; none = added by hand (the caller listed it)
 * @param {{addFromJoin?: Function}|null} [a.points]  the shell's points list
 * @param {string|null} [a.saved]      the saved relay setting
 * @param {string|null} [a.primaryUrl] the primary socket's url
 * @param {(url: string) => Promise<any>} [a.setRelay]  the shell's set-relay path
 * @param {(url: string) => Promise<any>} a.addRelay    the agent's `addRelay` (awaiting the socket)
 * @param {() => any} [a.registerPresence]  registers the circle addresses on every relay again
 * @returns {Promise<{route: 'set-relay'|'add', ok: boolean, error?: string}>}
 */
export async function takeUpPoint(url, { circleId = null, points = null, saved = null, primaryUrl = null, setRelay = null, addRelay, registerPresence = null } = {}) {
  if (circleId) { try { points?.addFromJoin?.(url, circleId); } catch { /* the list is the screen's; the socket below is what reaches */ } }
  const route = handAddedPointRoute({ saved, primaryUrl });
  if (route === 'set-relay' && typeof setRelay === 'function') {
    const r = await setRelay(url);
    return { route, ok: !(r && r.ok === false), ...(r?.error ? { error: r.error } : {}) };
  }
  const r = await addRelay(url);
  try { registerPresence?.(); } catch { /* registered again at the next connect */ }
  return { route: 'add', ok: !(r && r.ok === false), ...(r?.error ? { error: r.error } : {}) };
}

/**
 * A POINT THE PERSON TAKES UP BY HER OWN HAND, both halves: recorded as hers (`addManually`), then taken up
 * (`takeUpPoint`). The points screen's add box and the add-contact sheet's "use this connection point" are the same act,
 * so they say the same thing when it does not work. A point that is listed but not connected is a different (and
 * recoverable) state from one that was never accepted: `listed` says which.
 *
 * @param {string} url
 * @param {object} bag   what `takeUpPoint` takes; `bag.points` is the saving points store
 * @param {object} [o]
 * @param {() => void} [o.onListed]   the point is on the list now, the dial follows (a screen repaints here)
 * @returns {Promise<{ok: boolean, listed: boolean, errorKey: string|null}>}
 */
export async function takeUpPointByHand(url, bag = {}, { onListed = null } = {}) {
  let added = null;
  try { added = bag?.points?.addManually?.(url) ?? null; } catch { added = null; }
  if (!added?.ok) return { ok: false, listed: false, errorKey: pointAddErrorKey(added?.reason) };
  try { onListed?.(); } catch { /* the screen's own repaint */ }
  try {
    const r = await takeUpPoint(url, bag);
    return r.ok ? { ok: true, listed: true, errorKey: null } : { ok: false, listed: true, errorKey: 'circle.nearbyScreen.point_add_failed' };
  } catch { return { ok: false, listed: true, errorKey: 'circle.nearbyScreen.point_add_failed' }; }
}

/**
 * Removing a point that IS the saved relay setting empties that setting too. Otherwise the device still "knows" the
 * relay it was just told to forget: no "nobody can reach you", and the next start dials the removed point again. The
 * shell empties it through its one set-relay path (an empty value = no connection point).
 *
 * @param {{ url: string, saved?: string|null }} a
 * @returns {boolean}
 */
export function removingForgetsRelaySetting({ url, saved = null } = {}) {
  const a = typeof url === 'string' ? url.trim().replace(/\/+$/, '') : '';
  const b = typeof saved === 'string' ? saved.trim().replace(/\/+$/, '') : '';
  return !!a && a === b;
}

/**
 * The relay question — asked only when this device knows NO relay at all.
 *
 * There is no default relay: a relay is a setting the person makes, an invite or enroll offer carries one, or the
 * build/boot hands one in as an argument. A device with none of those can still reach what is near it (NKN), so the
 * question is not asked at launch; a shell asks it at the first action that NEEDS a relay — making an invite, which
 * would otherwise carry none, so the person joining would get none either. "Later" is an answer for this session:
 * the question waits for the next app start, it does not come back on every tap.
 *
 * `read()` returns what the device knows right now — `{ saved, arg, list }`: the saved setting, the build/boot
 * argument, and the connection points a circle recorded (`store.list()`). Sync or async. The answer is saved through
 * the existing relay setting (`set-relay`), so no second store holds it.
 *
 * @param {object} deps
 * @param {() => ({ saved?: string|null, arg?: string|null, list?: Array<object> } | Promise<object>)} deps.read
 * @returns {{ check: () => Promise<{ ask: boolean }>, later: () => void, knows: () => Promise<boolean> }}
 */
export function createRelayQuestion({ read } = {}) {
  let deferred = false;
  return {
    async check() {
      if (deferred) return { ask: false };
      let known = null;
      try { known = knownRelayUrl((await read?.()) ?? {}); } catch { known = null; }
      return { ask: !known };
    },
    /** "Later": not again this session. */
    later() { deferred = true; },
    /** Does this device know a relay at all (saved, given, or on the list)? "Later" does not change the answer. */
    async knows() {
      try { return !!knownRelayUrl((await read?.()) ?? {}); } catch { return false; }
    },
  };
}

/**
 * Rule 1, applied EARLIER — the endpoint a joiner must be on **before** the redeem, or `null`.
 *
 * `recordJoinedCirclePoints` above runs from the join callback, which needs a circle id, which only
 * exists once the join has succeeded. That ordering has a hole in it, and S4 walked straight into it
 * (J-CP1, 2026-07-29): the redeem has to reach an admin who is only reachable on the circle's relay, but
 * the joiner does not adopt that relay until after the redeem lands. On real hardware the phone fell back
 * to NKN, waited 15s for an HI that could never come, and the join died — with the relay it needed sitting
 * decoded in the invite the whole time.
 *
 * It stays invisible whenever the two happen to share a transport (both on NKN, or one LAN with mDNS),
 * which is why it survived this long. The realistic case — an admin on a relay, a newcomer on defaults —
 * is the one that breaks.
 *
 * This decides; it never connects. The host owns the socket (see `setActive`), so the join path takes a
 * `dialEndpoint` seam and the shells supply it.
 *
 * @param {object} a
 * @param {object|null} a.invite      the DECODED invite (`relayUrl` is the field read).
 * @param {string|string[]|null} [a.activeUrl]  the relay(s) this device is already on, if any.
 * @returns {string|null} the url to dial, or null when there is nothing to do.
 */
export function endpointToDialForInvite({ invite, activeUrl = null } = {}) {
  const url = typeof invite?.relayUrl === 'string' ? invite.relayUrl.trim() : '';
  if (!url || !isUrl(url, POINT_KIND.RELAY)) return null;
  // Already there ⇒ nothing to do. `activeUrl` is the relay this device is on, or — since a device is on
  // every relay its circles ride (2026-09-08) — the list of them.
  const on = Array.isArray(activeUrl) ? activeUrl : [activeUrl];
  if (on.some((u) => typeof u === 'string' && u.trim() === url)) return null;
  return url;
}

// ── Persistence + migration ─────────────────────────────────────────────────

const POINTS_STORAGE_KEY = storageName('connectionPoints');

/** localStorage-backed IO (web). Mirrors `relayPref.js` so both settings persist the same way. */
export function localStorageConnectionPointsIo(storage = globalThis.localStorage) {
  // SYNC on the web (read at boot, before any key): the same rule as `getJson`, inline — a value that does not parse
  // is kept (every save refused) and said into the device's one notice; the defaults hold meanwhile
  let kept = false;
  return {
    load: () => {
      let raw;
      try { raw = storage?.getItem(POINTS_STORAGE_KEY); } catch { return {}; }
      if (raw == null || raw === '') { kept = false; return {}; }
      try { const v = JSON.parse(raw); kept = false; return v; }
      catch {
        kept = true;
        try { reportNotReadable({ name: `the connection points: ${POINTS_STORAGE_KEY}`, kind: 'settings', reason: 'unparseable' }); } catch { /* never breaks a read */ }
        return {};
      }
    },
    save: (v) => { if (kept) return; try { storage?.setItem(POINTS_STORAGE_KEY, JSON.stringify(v ?? {})); } catch { /* ignore */ } },
  };
}

/** AsyncStorage-backed IO (mobile). */
export function asyncStorageConnectionPointsIo(AsyncStorage) {
  const kv = AsyncStorage ? jsonKv(AsyncStorage, { name: 'the connection points', kind: 'settings' }) : null;
  return {
    load: async () => {
      try { return (kv ? await kv.getJson(POINTS_STORAGE_KEY) : null) ?? {}; }   // not JSON = kept + refused + said
      catch { return {}; }
    },
    save: async (v) => {
      try { await kv?.setItem(POINTS_STORAGE_KEY, JSON.stringify(v ?? {})); }
      catch { /* ignore */ }
    },
  };
}

/**
 * Fold the OLD single-relay setting into the list.
 *
 * Non-destructive on purpose. The old key (`relayPref`) is what boot still reads to decide what to connect
 * to, so this seeds the list from it rather than replacing it — a migration that broke connectivity to
 * introduce a settings screen would be a bad trade. The old value simply appears as a point you added, and
 * as the active one, because it is what the device is actually connected to.
 *
 * Idempotent: once the url is in the list, running again changes nothing.
 *
 * @param {object} a
 * @param {string|null} a.relayUrl   whatever `resolveRelayUrl` produced
 * @param {object} a.points          a `createConnectionPoints` store
 * @returns {{migrated: boolean}}
 */
export function adoptExistingRelay({ relayUrl, points } = {}) {
  if (!relayUrl || !points?.list) return { migrated: false };
  const known = points.list().some((p) => p.url === relayUrl);
  if (!known) points.addManually(relayUrl);
  // Either way, mark it live — this IS the connection the device has.
  points.setActive?.(relayUrl);
  return { migrated: !known };
}


/**
 * THE RELAY TRAVELS WITH EVERY SHARE, AND A DEVICE WITHOUT ONE ADOPTS IT (Frits 2026-10-30).
 *
 * A scanned contact card names the relays its person is on. Until now those became only the CONTACT's points, and a
 * device with no relay of its own dialled the first one at its first send to that contact: silent, not at the scan,
 * and not saved, so after a restart it was unreachable again. Here, at the scan: a device that knows no relay saves
 * the card's first point as its own (adopted, so `bootRelayUrl` reconnects to it after a restart), dials it, and only
 * when the dial did not fail marks it active and says once whose point it now uses. A device with a relay keeps its own: a
 * card never reconfigures a device that already chose.
 *
 * AND ONLY WITH HER YES (Frits 2026-12-27: "it's all about choice, so changing settings should always ask the user to
 * accept"): before anything is saved or dialled, `accept({url, host, name})` asks her; no `accept`, a no, or a question
 * that throws adopts nothing (the contact is added either way, and the point still serves that contact).
 *
 * @param {object} a
 * @param {object} a.store          a `createConnectionPoints` store that saves
 * @param {boolean} a.knowsRelay    whether this device knows a relay already (the relay question's `knows()`)
 * @param {string[]} [a.points]     the card's relays, as the added contact carries them
 * @param {(url: string) => Promise<any>} a.dial   the host's dial (the agent's `addRelay(url, {awaitReady})`)
 * @param {string} [a.name]         who the card is, for the line
 * @param {(key: string, params?: object) => string} a.t
 * @param {boolean} [a.cardPointsMayBeLocal]   a test host's boot option (`cardPointLeftOut`)
 * @param {(q: {url: string, host: string, name: string}) => Promise<boolean>} [a.accept]   the shell's question to her
 * @returns {Promise<{adopted: string|null, say: string|null}>}
 */
export async function adoptInheritedPoint({ store, knowsRelay, points = [], dial, name = '', t, cardPointsMayBeLocal = false, accept = null } = {}) {
  if (knowsRelay !== false || !store) return { adopted: null, say: null };
  // a device that knows no relay rides none: a card's point on the own machine or network is never adopted by the scan
  const url = (Array.isArray(points) ? points : []).find((u) => isRelayUrl(u) && !cardPointLeftOut(u, { mayBeLocal: cardPointsMayBeLocal })) ?? null;
  if (!url) return { adopted: null, say: null };
  let yes = false;
  try { yes = typeof accept === 'function' && (await accept({ url, host: (() => { try { return new URL(url).host; } catch { return url; } })(), name })) === true; } catch { yes = false; }
  if (!yes || !store.addFromContact(url)?.ok) return { adopted: null, say: null };
  let dialled = null;
  try { dialled = await dial?.(url); } catch { dialled = { ok: false }; }
  const reached = !(dialled && dialled.ok === false);
  // a failed dial keeps the point saved (the boot retries it) and claims nothing: the no-connection-point line stays true
  if (!reached) return { adopted: url, say: null };
  store.setActive?.(url);
  return { adopted: url, say: typeof t === 'function' ? t('circle.nearbyScreen.point_adopted_from', { name }) : null };
}

/**
 * THE QUESTION BEFORE A CARD'S POINT BECOMES THE DEVICE'S OWN (`adoptInheritedPoint`'s `accept`): the words both shells
 * paint, a question with a yes and a no. A shell asks it and answers true only for the yes.
 * @param {{host: string, name: string}} q
 * @returns {{ask: {key: string, params: object}, yesKey: string, noKey: string}}
 */
export function adoptPointQuestion({ host = '', name = '' } = {}) {
  return {
    ask: { key: 'circle.nearbyScreen.point_adopt_ask', params: { point: host, name } },
    yesKey: 'circle.nearbyScreen.point_adopt_yes',
    noKey: 'circle.nearbyScreen.point_adopt_no',
  };
}

/**
 * THE "CARRIES:" LINE of a point on the points screen: which circles ride it, each by its NAME (the name this device
 * holds for it), one without a name, or not known here, as the shared "Circle without a name" — never its id, a key a
 * person cannot read. Both shells paint this string and decide nothing about it.
 *
 * @param {{circles?: string[]}} point                 a point as `withRiddenCircles` returns it
 * @param {object} a
 * @param {(circleId: string) => (string|null)} a.nameOf  this device's name for a circle
 * @param {(key: string, params?: object) => string} a.t
 * @returns {string}
 */
export function pointCarriesLine(point, { nameOf, t }) {
  const ids = Array.isArray(point?.circles) ? point.circles : [];
  if (!ids.length) return t('circle.nearbyScreen.point_carries_none');
  return t('circle.nearbyScreen.point_carries', { circles: circleNamesList(ids, { nameOf, t }) });
}

/** Circles by the name this device holds for each, one without a name (or not known here) as the shared no-name label. */
function circleNamesList(ids, { nameOf, t }) {
  const unnamed = t('circle.launcher.unnamed');
  return ids.map((id) => {
    let n = null;
    try { n = typeof nameOf === 'function' ? nameOf(id) : null; } catch { n = null; }
    return typeof n === 'string' && n.trim() && n.trim() !== id ? n.trim() : unnamed;
  }).join(', ');
}

/**
 * THE REMOVE WARNING of a point, in place: the circles it CUTS OFF (no other point) and those still reachable another
 * way, each by its name as the "Carries:" line gives it, never its id. Two statements, so the severe case never hides
 * in the mild one; a side with no circles has no line (null). Both shells paint these strings and decide nothing.
 *
 * @param {{losesReachability?: string[], stillReachable?: string[]}|null} removing  the impact preview of the removal
 * @param {{nameOf: (circleId: string) => (string|null), t: (key: string, params?: object) => string}} a
 * @returns {{cutOff: string|null, stillOk: string|null}}
 */
export function pointRemoveImpactLines(removing, { nameOf, t }) {
  const cut = Array.isArray(removing?.losesReachability) ? removing.losesReachability : [];
  const ok = Array.isArray(removing?.stillReachable) ? removing.stillReachable : [];
  return {
    cutOff: cut.length ? t('circle.nearbyScreen.remove_cuts_off', { circles: circleNamesList(cut, { nameOf, t }) }) : null,
    stillOk: ok.length ? t('circle.nearbyScreen.remove_still_ok', { circles: circleNamesList(ok, { nameOf, t }) }) : null,
  };
}
