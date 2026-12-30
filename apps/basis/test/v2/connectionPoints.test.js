/**
 * Connection points (Nearby step I, §7).
 *
 * The only question anyone actually asks about a relay is **"if I remove this, what breaks?"** — so most of
 * these tests are about answering it truthfully, and about the distinction that makes the answer useful:
 * a circle with a second point is inconvenienced; a circle left with none is cut off.
 */
import { describe, it, expect, vi } from 'vitest';
import {
  createConnectionPoints, POINT_SOURCE, POINT_KIND, adoptExistingRelay,
  localStorageConnectionPointsIo, asyncStorageConnectionPointsIo, recordJoinedCirclePoints, bootRelayUrl, bootRelayUrls, endpointToDialForInvite, pointStatus, relayUrlsForCircles, contactRelayScope, cardPointOnAddSheet,
  withRiddenCircles, riddenRelayUrls, pointCarriesLine, pointRemoveImpactLines,
  recordMadeCirclePoints, circleRelayUrls, inviteRelayUrl,
} from '../../src/v2/connectionPoints.js';

const A = 'wss://a.example';
const B = 'wss://b.example';
const T0 = 1_700_000_000_000;

function build({ initial, save } = {}) {
  let clock = T0;
  return createConnectionPoints({ initial, save, now: () => (clock += 10) });
}

describe('joining populates the list (rule 1)', () => {
  it('redeeming an invite adds the circle’s endpoint, already adopted', () => {
    // You never hand-configure a relay in order to join something — that is the step that loses people.
    const cp = build();
    expect(cp.addFromJoin(A, 'c1')).toEqual({ ok: true });

    const [point] = cp.list();
    expect(point).toMatchObject({ url: A, source: POINT_SOURCE.JOIN, adopted: true, circles: ['c1'] });
  });

  it('a second circle on the same point does not duplicate it', () => {
    const cp = build();
    cp.addFromJoin(A, 'c1');
    cp.addFromJoin(A, 'c2');
    expect(cp.list()).toHaveLength(1);
    expect(cp.circlesFor(A).sort()).toEqual(['c1', 'c2']);
  });

  it('rejects a non-endpoint', () => {
    const cp = build();
    expect(cp.addFromJoin('not-a-url', 'c1')).toMatchObject({ ok: false });
    expect(cp.addManually('http://a.example')).toMatchObject({ ok: false, reason: 'invalid-url' });
    expect(cp.addManually(A)).toEqual({ ok: true });
  });
});

describe('the mapping goes BOTH ways (rule 2)', () => {
  it('answers "which points does this circle have" and "which circles ride this point"', () => {
    // One direction alone cannot answer the removal question.
    const cp = build();
    cp.addFromJoin(A, 'c1');
    cp.addFromJoin(A, 'c2');
    cp.addFromJoin(B, 'c2');

    expect(cp.pointsFor('c2').map((p) => p.url).sort()).toEqual([A, B]);
    expect(cp.pointsFor('c1').map((p) => p.url)).toEqual([A]);
    expect(cp.circlesFor(B)).toEqual(['c2']);
    expect(cp.circlesFor('wss://nope')).toEqual([]);
  });
});

describe('removal is honest (rule 3)', () => {
  it('THE DISTINCTION: cut off vs merely inconvenienced', () => {
    // Presenting these as one list of "affected circles" is how someone clicks through a warning that
    // actually mattered.
    const cp = build();
    cp.addFromJoin(A, 'only-here');     // A is this circle's only point
    cp.addFromJoin(A, 'also-on-b');
    cp.addFromJoin(B, 'also-on-b');

    const impact = cp.impactOfRemoving(A);
    expect(impact.known).toBe(true);
    expect(impact.losesReachability).toEqual(['only-here']);
    expect(impact.stillReachable).toEqual(['also-on-b']);
  });

  it('previewing does NOT remove', () => {
    const cp = build();
    cp.addFromJoin(A, 'c1');
    cp.impactOfRemoving(A);
    expect(cp.list()).toHaveLength(1);
  });

  it('removing returns the same truth, so a caller that skipped the preview still gets it', () => {
    const cp = build();
    cp.addFromJoin(A, 'c1');
    const r = cp.remove(A);
    expect(r).toMatchObject({ ok: true, losesReachability: ['c1'], stillReachable: [] });
    expect(cp.list()).toEqual([]);
  });

  it('a SUGGESTED alternative does not count as still-reachable', () => {
    // A point the device has not adopted is not carrying anything, so counting it would understate the
    // damage — the exact direction a warning must not err in.
    const cp = build();
    cp.addFromJoin(A, 'c1');
    cp.suggest(B, 'c1');

    expect(cp.impactOfRemoving(A).losesReachability).toEqual(['c1']);

    cp.adopt(B);
    expect(cp.impactOfRemoving(A)).toMatchObject({ losesReachability: [], stillReachable: ['c1'] });
  });

  it('removing something unknown says so rather than pretending', () => {
    const cp = build();
    expect(cp.remove('wss://never.seen')).toMatchObject({ ok: false, reason: 'unknown-point' });
    expect(cp.impactOfRemoving('wss://never.seen')).toMatchObject({ known: false, circles: [] });
  });
});

describe('the circle suggests, the device decides (rule 4)', () => {
  it('a suggestion is LISTED but not adopted', () => {
    // Information, not reconfiguration: a circle telling you where it can be reached is not a circle
    // changing how your device connects.
    const cp = build();
    cp.suggest(A, 'c1');
    const [point] = cp.list();
    expect(point).toMatchObject({ source: POINT_SOURCE.SUGGESTED, adopted: false, circles: ['c1'] });
  });

  it('adopting is a separate act', () => {
    const cp = build();
    cp.suggest(A, 'c1');
    expect(cp.adopt(A)).toEqual({ ok: true });
    expect(cp.list()[0].adopted).toBe(true);
  });

  it('a suggestion for a point I already use just adds the circle', () => {
    const cp = build();
    cp.addFromJoin(A, 'c1');
    expect(cp.suggest(A, 'c2')).toMatchObject({ ok: true, alreadyKnown: true });
    expect(cp.list()[0].adopted).toBe(true);          // and does NOT un-adopt it
    expect(cp.circlesFor(A).sort()).toEqual(['c1', 'c2']);
  });

  it('adopting something unknown fails rather than inventing a point', () => {
    expect(build().adopt('wss://never.seen')).toMatchObject({ ok: false, reason: 'unknown-point' });
  });
});

describe('persistence and watching', () => {
  it('saves a round-trippable snapshot on every change', () => {
    const save = vi.fn();
    const cp = build({ save });
    cp.addFromJoin(A, 'c1');
    expect(save).toHaveBeenCalledTimes(1);

    const restored = build({ initial: save.mock.calls.at(-1)[0] });
    expect(restored.list()[0]).toMatchObject({ url: A, circles: ['c1'], adopted: true });
  });

  it('a failing save does not break the list for this session', () => {
    const cp = build({ save: () => { throw new Error('disk full'); } });
    expect(() => cp.addFromJoin(A, 'c1')).not.toThrow();
    expect(cp.list()).toHaveLength(1);
  });

  it('restores an un-adopted suggestion as un-adopted', () => {
    const cp = build({ initial: { [A]: { source: 'suggested', circles: ['c1'], adopted: false } } });
    expect(cp.list()[0].adopted).toBe(false);
  });

  it('ignores junk in the restored state', () => {
    const cp = build({ initial: { 'not-a-url': { circles: ['c1'] }, [A]: {} } });
    expect(cp.list().map((p) => p.url)).toEqual([A]);
  });

  it('notifies watchers, and unsubscribing stops it', () => {
    const cp = build();
    const seen = vi.fn();
    const off = cp.subscribe(seen);
    cp.addFromJoin(A, 'c1');
    expect(seen).toHaveBeenCalled();

    off();
    seen.mockClear();
    cp.addFromJoin(B, 'c2');
    expect(seen).not.toHaveBeenCalled();
  });

  it('a throwing watcher does not stop the others', () => {
    const cp = build();
    const good = vi.fn();
    cp.subscribe(() => { throw new Error('bad render'); });
    cp.subscribe(good);
    cp.addFromJoin(A, 'c1');
    expect(good).toHaveBeenCalled();
  });
});

describe('one is live, the rest are standby', () => {
  it('the substrate connects to ONE relay, so exactly one point is active', () => {
    // A list showing five points as though all were carrying traffic would be a lie.
    const cp = build();
    cp.addFromJoin(A, 'c1');
    cp.addFromJoin(B, 'c2');
    expect(cp.list().filter((p) => p.active)).toHaveLength(0);

    cp.setActive(A);
    expect(cp.list().find((p) => p.url === A).active).toBe(true);
    expect(cp.list().find((p) => p.url === B).active).toBe(false);
    expect(cp.activeUrl()).toBe(A);
  });

  it('the store DESCRIBES the connection, it does not make one', () => {
    // Setting a point we do not have would let the list claim something the transport disagrees with.
    const cp = build();
    expect(cp.setActive('wss://never.added')).toBeNull();
  });

  it('a STANDBY point still counts as "still reachable" — switching is a reconnect, not a re-join', () => {
    const cp = build();
    cp.addFromJoin(A, 'c1');
    cp.addFromJoin(B, 'c1');
    cp.setActive(A);
    expect(cp.impactOfRemoving(A)).toMatchObject({ losesReachability: [], stillReachable: ['c1'] });
  });

  it('but removing the LIVE point is flagged as its own event', () => {
    // Even when nothing is cut off, the connection drops until another is chosen.
    const cp = build();
    cp.addFromJoin(A, 'c1');
    cp.addFromJoin(B, 'c1');
    cp.setActive(A);
    expect(cp.impactOfRemoving(A).wasActive).toBe(true);
    expect(cp.impactOfRemoving(B).wasActive).toBe(false);
  });

  it('removing the live point clears active rather than leaving a dangling one', () => {
    const cp = build();
    cp.addFromJoin(A, 'c1');
    cp.setActive(A);
    cp.remove(A);
    expect(cp.activeUrl()).toBeNull();
  });
});

describe('migrating the old single-relay setting', () => {
  it('folds the existing url in as a point, and marks it live', () => {
    const cp = build();
    expect(adoptExistingRelay({ relayUrl: A, points: cp })).toEqual({ migrated: true });
    expect(cp.list()[0]).toMatchObject({ url: A, source: POINT_SOURCE.MANUAL });
    expect(cp.activeUrl()).toBe(A);
  });

  it('is idempotent — running it again changes nothing', () => {
    const cp = build();
    adoptExistingRelay({ relayUrl: A, points: cp });
    expect(adoptExistingRelay({ relayUrl: A, points: cp })).toEqual({ migrated: false });
    expect(cp.list()).toHaveLength(1);
  });

  it('marks an ALREADY-KNOWN url live without re-adding it', () => {
    const cp = build();
    cp.addFromJoin(A, 'c1');
    expect(adoptExistingRelay({ relayUrl: A, points: cp })).toEqual({ migrated: false });
    expect(cp.list()[0]).toMatchObject({ source: POINT_SOURCE.JOIN, active: true, circles: ['c1'] });
  });

  it('no relay configured ⇒ nothing to migrate', () => {
    const cp = build();
    expect(adoptExistingRelay({ relayUrl: null, points: cp })).toEqual({ migrated: false });
    expect(cp.list()).toEqual([]);
  });
});

describe('the persistence adapters', () => {
  it('localStorage IO round-trips', () => {
    const mem = new Map();
    const io = localStorageConnectionPointsIo({
      getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v),
    });
    io.save({ [A]: { url: A, source: 'join', circles: ['c1'], adopted: true } });
    expect(io.load()[A]).toMatchObject({ url: A, circles: ['c1'] });
  });

  it('a corrupt or absent store loads as empty rather than throwing', () => {
    const io = localStorageConnectionPointsIo({ getItem: () => 'not json', setItem: () => {} });
    expect(io.load()).toEqual({});
    expect(localStorageConnectionPointsIo(null).load()).toEqual({});
  });

  it('AsyncStorage IO round-trips', async () => {
    const mem = new Map();
    const io = asyncStorageConnectionPointsIo({
      getItem: async (k) => mem.get(k) ?? null, setItem: async (k, v) => { mem.set(k, v); },
    });
    await io.save({ [B]: { url: B, source: 'manual', circles: [], adopted: true } });
    expect((await io.load())[B]).toMatchObject({ url: B });
  });
});

describe('the pod as a connection point (NKN+pod circle, J-NP1/J-NP6)', () => {
  const POD = 'https://pod.example/circles/c1';

  it('a pod-backed circle lists its POD, so "what breaks if I remove this" has an answer', () => {
    const cp = build();
    expect(cp.addPodPoint(POD, 'c1')).toEqual({ ok: true });
    const [p] = cp.list();
    expect(p).toMatchObject({ kind: POINT_KIND.POD, url: POD, circles: ['c1'], adopted: true });
  });

  it('a pod point takes https and a relay point does not — each kind validates its own shape', () => {
    const cp = build();
    expect(cp.addPodPoint('wss://not-a-pod.example', 'c1')).toMatchObject({ ok: false });
    expect(cp.addFromJoin(POD, 'c1')).toMatchObject({ ok: false });          // https is not a relay
    expect(cp.addPodPoint(POD, 'c1')).toEqual({ ok: true });
  });

  it('a pod is NEVER "active" — that is a socket fact, and a pod has no socket', () => {
    // Claiming a pod was standby would be the same lie in the other direction: it is used whenever the
    // circle syncs. The flag is relay-only; renderers skip the line for pods.
    const cp = build();
    cp.addPodPoint(POD, 'c1');
    expect(cp.setActive(POD)).toBeNull();
    expect(cp.list()[0].active).toBe(false);

    cp.addFromJoin(A, 'c2');
    expect(cp.setActive(A)).toBe(A);
  });

  it('J-NP6: removing the pod of a pod-only circle names it CUT OFF', () => {
    // A pod-backed circle has no relay to fall back to; the impact calculation must not assume every
    // circle has an alternative.
    const cp = build();
    cp.addPodPoint(POD, 'pod-only-circle');
    expect(cp.impactOfRemoving(POD)).toMatchObject({ losesReachability: ['pod-only-circle'] });
  });

  it('a pod point survives a save/restore round-trip with its kind', () => {
    const save = vi.fn();
    const cp = build({ save });
    cp.addPodPoint(POD, 'c1');
    const restored = build({ initial: save.mock.calls.at(-1)[0] });
    expect(restored.list()[0]).toMatchObject({ kind: POINT_KIND.POD, url: POD });
  });
});

// ── Rule 1 on a JOIN — the shared recorder both shells call ─────────────────────────────────────────
describe('recordJoinedCirclePoints', () => {
  const POD = 'https://pod.example/circles/c1';

  it('records the pod AND the relay the invite carried', () => {
    const cp = build();
    const out = recordJoinedCirclePoints({ store: cp, invite: { podBacked: true, podUrl: POD, relayUrl: A }, circleId: 'c1' });
    expect(out.recorded.sort()).toEqual(['pod', 'relay']);
    expect(cp.list().map((p) => p.url).sort()).toEqual([POD, A].sort());
    expect(cp.circlesFor(A)).toContain('c1');       // G13 scoping reads this mapping
    expect(cp.circlesFor(POD)).toContain('c1');
  });

  it('relay-only invite records just the relay; pod fields absent add nothing', () => {
    const cp = build();
    const out = recordJoinedCirclePoints({ store: cp, invite: { relayUrl: B }, circleId: 'c2' });
    expect(out.recorded).toEqual(['relay']);
    expect(cp.list()).toHaveLength(1);
  });

  it('a podUrl WITHOUT podBacked is not recorded (the invite contract: url only ever beside the flag)', () => {
    const cp = build();
    const out = recordJoinedCirclePoints({ store: cp, invite: { podUrl: POD }, circleId: 'c3' });
    expect(out.recorded).toEqual([]);
    expect(cp.list()).toHaveLength(0);
  });

  it('malformed urls + a missing store are safe no-ops (a join must never break on this)', () => {
    const cp = build();
    expect(recordJoinedCirclePoints({ store: cp, invite: { relayUrl: 'http://not-a-socket', podBacked: true, podUrl: 'ftp://x' }, circleId: 'c4' }).recorded).toEqual([]);
    expect(recordJoinedCirclePoints({ invite: { relayUrl: A }, circleId: 'c4' }).recorded).toEqual([]);
    expect(recordJoinedCirclePoints({ store: cp, circleId: 'c4' }).recorded).toEqual([]);
  });
});

describe('bootRelayUrl — a device reconnects to a circle it already joined (2026-07-30)', () => {
  // The hole this closes: a device was only on a circle's relay WHILE joining it. The join dials the
  // endpoint the invite names and deliberately does not persist it, so after a restart the device was on
  // no relay, registered its per-circle addresses nowhere, and could not be reached in that circle. The
  // point was recorded the whole time. Found running the first message round-trip on hardware.
  const P = (url, over = {}) => ({ url, kind: POINT_KIND.RELAY, adopted: true, active: false, ...over });

  it('an explicit stored preference always wins', () => {
    // Someone who chose a relay keeps it. A joined circle must never quietly move them.
    expect(bootRelayUrl({ stored: 'ws://mine:8787', list: [P('ws://joined:8788')] })).toBe('ws://mine:8787');
  });

  it('else the point that was live last time', () => {
    expect(bootRelayUrl({ list: [P('ws://newer:1'), P('ws://was-active:2', { active: true })] }))
      .toBe('ws://was-active:2');
  });

  it('else the newest adopted relay — in practice the circle joined most recently', () => {
    expect(bootRelayUrl({ list: [P('ws://newest:1'), P('ws://older:2')] })).toBe('ws://newest:1');
  });

  it('never a pod — it has no socket to connect to', () => {
    expect(bootRelayUrl({ list: [P('https://pod.example/anna/', { kind: POINT_KIND.POD }), P('ws://relay:1')] }))
      .toBe('ws://relay:1');
    expect(bootRelayUrl({ list: [P('https://pod.example/anna/', { kind: POINT_KIND.POD })] })).toBeNull();
  });

  it('never a merely SUGGESTED point — rule 4 says the device adopts, and a boot is not adopting', () => {
    expect(bootRelayUrl({ list: [P('ws://suggested:1', { adopted: false })] })).toBeNull();
    // …but once adopted it is fair game.
    expect(bootRelayUrl({ list: [P('ws://suggested:1', { adopted: true })] })).toBe('ws://suggested:1');
  });

  it('junk in the list cannot become a boot target', () => {
    expect(bootRelayUrl({ list: [P('not-a-url'), P('https://a-pod/'), P('ws://good:1')] })).toBe('ws://good:1');
  });

  it('nothing stored and nothing recorded ⇒ null, which is the previous behaviour', () => {
    expect(bootRelayUrl({})).toBeNull();
    expect(bootRelayUrl({ stored: '   ', list: [] })).toBeNull();
  });
});

describe('bootRelayUrls — a device is on every relay its circles ride (2026-09-08)', () => {
  const P = (url, over = {}) => ({ url, kind: POINT_KIND.RELAY, adopted: true, active: false, ...over });

  it('the primary first, then each adopted relay point, unique', () => {
    expect(bootRelayUrls({ stored: 'ws://mine:8787', list: [P('ws://joined:8788'), P('ws://mine:8787'), P('ws://other:1')] }))
      .toEqual(['ws://mine:8787', 'ws://joined:8788', 'ws://other:1']);
  });
  it('pods, unadopted and malformed points are not relays to dial', () => {
    expect(bootRelayUrls({ list: [P('https://pod.example/anna/', { kind: POINT_KIND.POD }), P('ws://no', { adopted: false }), P('http://x'), P('ws://yes:1')] }))
      .toEqual(['ws://yes:1']);
  });
  it('no relay anywhere ⇒ an empty list, and a list without a setting is led by what bootRelayUrl picks', () => {
    expect(bootRelayUrls({})).toEqual([]);
    expect(bootRelayUrls({ list: [P('ws://newer:1'), P('ws://was-active:2', { active: true })] }))
      .toEqual(['ws://was-active:2', 'ws://newer:1']);
  });
  it('endpointToDialForInvite treats the set of relays the device is on as "already there"', () => {
    const invite = { relayUrl: 'ws://joined:8788' };
    expect(endpointToDialForInvite({ invite, activeUrl: ['ws://mine:8787', 'ws://joined:8788'] })).toBeNull();
    expect(endpointToDialForInvite({ invite, activeUrl: ['ws://mine:8787'] })).toBe('ws://joined:8788');
    expect(endpointToDialForInvite({ invite, activeUrl: 'ws://joined:8788' })).toBeNull();
  });
});

describe('pointStatus — what a point IS now that several relays are live at once (2026-09-08)', () => {
  const P = (url, over = {}) => ({ url, kind: POINT_KIND.RELAY, adopted: true, active: false, ...over });
  const R = (url, over = {}) => ({ url, primary: false, connected: true, ...over });

  it('the live list decides: your own relay, another connected one, or one you are not on', () => {
    const relays = [R('ws://mine:1', { primary: true }), R('ws://theirs:2')];
    expect(pointStatus(P('ws://mine:1'), relays)).toBe('primary');
    expect(pointStatus(P('ws://theirs:2'), relays)).toBe('connected');
    expect(pointStatus(P('ws://unknown:3'), relays)).toBe('offline');
    expect(pointStatus(P('ws://theirs:2'), [R('ws://theirs:2', { connected: false })])).toBe('offline');
  });

  it('a pod is never "connected" — it has no socket to be connected on', () => {
    expect(pointStatus(P('https://pod.example/anna/', { kind: POINT_KIND.POD }), [])).toBe('pod');
  });

  it('with no live list (the panel opened before the agent came up) the store’s memory stands in', () => {
    expect(pointStatus(P('ws://mine:1', { active: true }), [])).toBe('primary');
    expect(pointStatus(P('ws://other:2'), [])).toBe('offline');
  });

  it('but once the agent IS up, an empty live list means exactly that: no socket, "offline" — never "in use"', () => {
    // 2026-09-18: the relay was never dialled (NKN blocked it), the live list was empty, and the panel said
    // the person's own relay was "Nu in gebruik" — the memory fallback, read as a live fact. The fallback
    // is for a panel opened BEFORE the agent exists, and only then.
    expect(pointStatus(P('ws://mine:1', { active: true }), [], { agentUp: true })).toBe('offline');
    expect(pointStatus(P('ws://mine:1', { active: true }), [], { agentUp: false })).toBe('primary');
  });
});

describe('relayUrlsForCircles — the union that turns shared kringen into reachable relays', () => {
  it('dedupes across circles, keeps order, and drops pods and unadopted points', () => {
    const byCircle = {
      a: [{ url: 'ws://one:1' }, { url: 'https://pod/', kind: POINT_KIND.POD }],
      b: [{ url: 'ws://one:1' }, { url: 'ws://two:2' }, { url: 'ws://no:3', adopted: false }],
    };
    expect(relayUrlsForCircles(['a', 'b'], (c) => byCircle[c] ?? [])).toEqual(['ws://one:1', 'ws://two:2']);
  });
  it('a circle with no points, an unknown circle, and bad input all contribute nothing', () => {
    expect(relayUrlsForCircles(['x'], () => [])).toEqual([]);
    expect(relayUrlsForCircles(['x'], () => { throw new Error('boom'); })).toEqual([]);
    expect(relayUrlsForCircles(null, () => [{ url: 'ws://a:1' }])).toEqual([]);
    expect(relayUrlsForCircles(['x'], null)).toEqual([]);
  });
});

describe('contactRelayScope — a message to a PERSON rides the relays of the kringen we share (2026-09-08)', () => {
  const circles = { anna: ['k1', 'k2'], bram: ['k3'], carla: [] };
  const points = { k1: [{ url: 'ws://mine:1' }], k2: [{ url: 'ws://theirs:2' }], k3: [] };
  const scope = (to) => contactRelayScope({
    to, circlesForPeer: (a) => circles[a] ?? [], circlePointsFor: (c) => points[c] ?? [],
  });

  it('the union of their kringen\u2019s relays, so someone I know from another relay is reached there', () => {
    expect(scope('anna')).toEqual({ points: ['ws://mine:1', 'ws://theirs:2'] });
  });

  it('no shared kring, or none with a recorded relay \u21d2 null \u2014 the send stays exactly as it was', () => {
    expect(scope('carla')).toBeNull();          // we share nothing
    expect(scope('bram')).toBeNull();           // shared, but the kring rides the deployment default
    expect(scope('stranger')).toBeNull();       // never seen
    expect(contactRelayScope({ to: 'anna' })).toBeNull();        // no index wired
    expect(contactRelayScope({ circlesForPeer: () => ['k1'], circlePointsFor: (c) => points[c] })).toBeNull();
  });

  it('the points the person\u2019s own CARD named come first, then the kringen\u2019s; a card alone is a route (2026-09-13)', () => {
    const withCard = (to, contactPoints) => contactRelayScope({
      to, contactPoints, circlesForPeer: (a) => circles[a] ?? [], circlePointsFor: (c) => points[c] ?? [],
    });
    // Their own word first; a relay both name is not listed twice (here it comes from the kring: named by the card
    // alone, an address on the own network would be left out).
    expect(withCard('anna', ['wss://card.example', 'ws://theirs:2'])).toEqual({ points: ['wss://card.example', 'ws://mine:1', 'ws://theirs:2'] });
    // No kring in common, but a card: that IS the route — the case that had none before.
    expect(withCard('carla', ['wss://card.example'])).toEqual({ points: ['wss://card.example'] });
    // A card naming nothing usable (a pod url, junk) adds nothing.
    expect(withCard('carla', ['https://pod.example', '', null])).toBeNull();
    expect(withCard('anna', ['nonsense'])).toEqual({ points: ['ws://mine:1', 'ws://theirs:2'] });
  });

  it('a card\'s point on the own machine or network is left out, unless this device rides it as its own', () => {
    const withCard = (contactPoints, ridden = []) => contactRelayScope({
      to: 'carla', contactPoints, ridden, cardPointsMayBeLocal: false, circlesForPeer: () => [], circlePointsFor: () => [],
    });
    // a stranger's card may not make this device open a socket to its own machine, its router or a neighbour's box
    for (const local of ['ws://127.0.0.1:8787', 'ws://192.168.1.1:80', 'wss://192.168.1.1', 'wss://printer.local', 'ws://100.64.0.1:8787', 'wss://[::1]:9']) {
      expect(withCard([local]), local).toBeNull();
    }
    // the public point beside it stays, in the card's order
    expect(withCard(['ws://192.168.1.1:80', 'wss://card.example'])).toEqual({ points: ['wss://card.example'] });
    // a point the person set herself (this device rides it as its own) is hers to use, whoever names it
    expect(withCard(['ws://127.0.0.1:8787'], ['ws://127.0.0.1:8787'])).toEqual({ points: ['ws://127.0.0.1:8787'] });
    expect(withCard(['ws://127.0.0.1:8787'], ['ws://127.0.0.1:9999'])).toBeNull();
  });

  it('a local point she chose for THIS contact on the add sheet is used for them (and only for them: it is their row\'s)', () => {
    const scope = (chosen) => contactRelayScope({
      to: 'carla', contactPoints: ['ws://192.168.1.20:8787'], chosen, cardPointsMayBeLocal: false, circlesForPeer: () => [], circlePointsFor: () => [],
    });
    expect(scope(['ws://192.168.1.20:8787'])).toEqual({ points: ['ws://192.168.1.20:8787'] });
    expect(scope([])).toBeNull();
    expect(scope(['ws://192.168.1.99:8787']), 'a choice of another point lets this one in nowhere').toBeNull();
  });

  it('a circle\'s local point is not a card\'s: the person joined that circle', () => {
    const r = contactRelayScope({
      to: 'anna', contactPoints: ['ws://10.0.0.5:8787'], cardPointsMayBeLocal: false,
      circlesForPeer: () => ['k1'], circlePointsFor: () => ['ws://10.0.0.9:8787'],
    });
    expect(r).toEqual({ points: ['ws://10.0.0.9:8787'] });
  });
});

describe('the circles a point carries: recorded at a join, and riding it now', () => {
  it('a circle made on a point added by hand is carried by it (the screen said "No circle uses this yet")', () => {
    const store = build();
    store.addManually(A);
    const shown = withRiddenCircles(store.list(), { circleIds: ['punt1525'], relays: [{ url: A }] });
    expect(shown.find((p) => p.url === A).circles).toEqual(['punt1525']);
  });
  it('a persona\'s circle rides the persona\'s own sockets, not the default list; a joined record stays', () => {
    const store = build();
    store.addManually(A); store.addManually(B);
    recordJoinedCirclePoints({ store, invite: { relayUrl: B }, circleId: 'joined' });
    const shown = withRiddenCircles(store.list(), {
      circleIds: ['werk', 'thuis'], relays: [{ url: A }], relaysOf: (c) => (c === 'werk' ? [{ url: B }] : null),
    });
    expect(shown.find((p) => p.url === A).circles).toEqual(['thuis']);
    expect(shown.find((p) => p.url === B).circles.sort()).toEqual(['joined', 'werk']);
    expect(riddenRelayUrls('werk', { relays: [{ url: A }], relaysOf: () => [B] })).toEqual([B]);
  });
});

describe('the remove warning reads the circles the "Carries:" line reads (L1405)', () => {
  it('a point that carries circles only by riding them warns that removing it cuts them off', () => {
    const store = build();
    store.addManually(A);
    const shown = withRiddenCircles(store.list(), { circleIds: ['nknaan', 'start'], relays: [{ url: A }] });
    expect(shown.find((p) => p.url === A).circles).toEqual(['nknaan', 'start']);
    expect(store.impactOfRemoving(A, shown)).toMatchObject({ known: true, circles: ['nknaan', 'start'], losesReachability: ['nknaan', 'start'], stillReachable: [] });
  });
  it('a circle riding a second adopted point is still reachable; one riding only a suggested point is cut off', () => {
    const store = build();
    store.addManually(A); store.addManually(B);
    store.suggest('wss://suggested.example', 'alleen');
    const shown = withRiddenCircles(store.list(), {
      circleIds: ['beide', 'alleen'], relays: [{ url: A }, { url: B }], relaysOf: (c) => (c === 'alleen' ? [{ url: A }] : null),
    });
    expect(store.impactOfRemoving(A, shown)).toMatchObject({ losesReachability: ['alleen'], stillReachable: ['beide'] });
  });
  it('a point the store does not hold stays unknown, whatever the shown list says', () => {
    const store = build();
    expect(store.impactOfRemoving(A, [{ url: A, circles: ['c1'], adopted: true }])).toMatchObject({ known: false, losesReachability: [] });
  });
});

describe('the "Carries:" line names each circle a point carries, never its id', () => {
  const t = (key, params) => (key === 'circle.nearbyScreen.point_carries' ? `Carries: ${params.circles}`
    : key === 'circle.nearbyScreen.point_carries_none' ? 'No circle uses this yet'
      : key === 'circle.launcher.unnamed' ? 'Circle without a name' : key);
  const names = { 'cid-aaaaaaaaaaaaaaaaaaaaaaaa': 'Buurtmoestuin', 'cid-bbbbbbbbbbbbbbbbbbbbbbbb': '  ' };
  const nameOf = (id) => names[id] ?? null;

  it('names each circle; one without a name (or not known here) is the shared no-name label', () => {
    const line = pointCarriesLine({ circles: ['cid-aaaaaaaaaaaaaaaaaaaaaaaa', 'cid-bbbbbbbbbbbbbbbbbbbbbbbb', 'cid-cccccccccccccccccccccccc'] }, { nameOf, t });
    expect(line).toBe('Carries: Buurtmoestuin, Circle without a name, Circle without a name');
    expect(line).not.toMatch(/cid-/);
  });

  it('a point no circle rides says so', () => {
    expect(pointCarriesLine({ circles: [] }, { nameOf, t })).toBe('No circle uses this yet');
    expect(pointCarriesLine({}, { nameOf, t })).toBe('No circle uses this yet');
  });
});

describe('the remove warning names the circles it cuts off, never their ids (phone walk 2026-12-06)', () => {
  const t = (key, params) => (key === 'circle.nearbyScreen.remove_cuts_off' ? `Removing this cuts off: ${params.circles}`
    : key === 'circle.nearbyScreen.remove_still_ok' ? `Still reachable another way: ${params.circles}`
      : key === 'circle.launcher.unnamed' ? 'Circle without a name' : key);
  const names = { '0431870588954d01e92a312c': 'NknAan1419', '20c4b1f9ffaa3b1b3d2535d2': 'Start1932', 'cid-help': 'Help' };
  const nameOf = (id) => names[id] ?? null;

  it('both lines take the names the Carries line uses; a circle not known here is the no-name label', () => {
    const lines = pointRemoveImpactLines({ losesReachability: ['0431870588954d01e92a312c', '20c4b1f9ffaa3b1b3d2535d2'], stillReachable: ['cid-help', 'cid-unknown'] }, { nameOf, t });
    expect(lines.cutOff).toBe('Removing this cuts off: NknAan1419, Start1932');
    expect(lines.stillOk).toBe('Still reachable another way: Help, Circle without a name');
    expect(`${lines.cutOff} ${lines.stillOk}`).not.toMatch(/[0-9a-f]{24}|cid-/);
  });

  it('a side with no circles has no line', () => {
    expect(pointRemoveImpactLines({ losesReachability: [], stillReachable: [] }, { nameOf, t })).toEqual({ cutOff: null, stillOk: null });
    expect(pointRemoveImpactLines(null, { nameOf, t })).toEqual({ cutOff: null, stillOk: null });
  });
});

describe('a relay held for one contact is not a point a circle rides', () => {
  it('the live list\'s entry marked `contactOnly` is left out; the same relay unmarked counts', () => {
    const relays = [{ url: 'wss://own.relay.test' }, { url: 'wss://card.relay.test', contactOnly: true }];
    expect(riddenRelayUrls('thuis', { relays })).toEqual(['wss://own.relay.test']);
    expect(riddenRelayUrls('thuis', { relays: relays.map((r) => ({ url: r.url, contactOnly: false })) })).toEqual(['wss://own.relay.test', 'wss://card.relay.test']);
    expect(withRiddenCircles([{ url: 'wss://card.relay.test', circles: [] }], { circleIds: ['thuis'], relays })[0].circles).toEqual([]);
  });
});

describe('a circle made on this device is recorded on the relay it rides', () => {
  it('the relay this device knows becomes the circle\'s point, the same one its invites name', () => {
    const store = createConnectionPoints();
    expect(recordMadeCirclePoints({ store, circleId: 'thuis', saved: 'wss://own.relay.test' })).toEqual({ recorded: ['relay'] });
    expect(circleRelayUrls(store.list(), 'thuis')).toEqual(['wss://own.relay.test']);
    expect(inviteRelayUrl({ circleId: 'thuis', pointsFor: (id) => store.pointsFor(id), saved: 'wss://other.relay.test', list: store.list() })).toBe('wss://own.relay.test');
  });
  it('a device that knows no relay records nothing; a pod point is not a relay', () => {
    const store = createConnectionPoints();
    expect(recordMadeCirclePoints({ store, circleId: 'thuis' })).toEqual({ recorded: [] });
    store.addPodPoint('https://pod.test/thuis/', 'thuis');
    expect(circleRelayUrls(store.list(), 'thuis')).toEqual([]);
  });
});

describe('the card\'s point on the add-contact screen: named before the contact is added', () => {
  const at = (points, o = {}) => cardPointOnAddSheet({ points, ...o });
  it('a card that names no usable point shows nothing', () => {
    expect(at([])).toBeNull();
    expect(at(['https://pod.example', 'nonsense', null])).toBeNull();
    expect(at(undefined)).toBeNull();
  });
  it('a point this device already rides is only named', () => {
    expect(at(['wss://relay.example'], { ridden: ['wss://relay.example'] })).toEqual({ url: 'wss://relay.example', host: 'relay.example', state: 'known' });
  });
  it('a new point is named as new: adding the contact is the approval', () => {
    expect(at(['wss://relay.bea.example:8443/x'])).toEqual({ url: 'wss://relay.bea.example:8443/x', host: 'relay.bea.example:8443', state: 'new' });
  });
  it('a point on the own machine or network is named as left out; a usable one beside it is the one shown', () => {
    expect(at(['ws://192.168.1.20:8787'])).toEqual({ url: 'ws://192.168.1.20:8787', host: '192.168.1.20:8787', state: 'local' });
    expect(at(['ws://192.168.1.20:8787', 'wss://relay.example'])).toEqual({ url: 'wss://relay.example', host: 'relay.example', state: 'new' });
    // ridden already (she set it herself): hers, only named
    expect(at(['ws://192.168.1.20:8787'], { ridden: ['ws://192.168.1.20:8787'] }).state).toBe('known');
    // a test host
    expect(at(['ws://127.0.0.1:8787'], { cardPointsMayBeLocal: true }).state).toBe('new');
  });
  it('a left-out local point she chose for this contact is named as chosen', () => {
    expect(at(['ws://192.168.1.20:8787'], { chosen: ['ws://192.168.1.20:8787'] })).toEqual({ url: 'ws://192.168.1.20:8787', host: '192.168.1.20:8787', state: 'chosen' });
    // a public point beside it still goes first, as the send does
    expect(at(['wss://relay.example', 'ws://192.168.1.20:8787'], { chosen: ['ws://192.168.1.20:8787'] }).state).toBe('new');
  });
  it('agrees with what the send will do: the point shown as usable is the first the scope gives', () => {
    const points = ['ws://10.0.0.5:1', 'wss://a.example', 'wss://b.example'];
    const scope = contactRelayScope({ to: 'carla', contactPoints: points, circlesForPeer: () => [] });
    expect(at(points).url).toBe(scope.points[0]);
  });
});
