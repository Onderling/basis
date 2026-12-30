/**
 * FITNESS — both shells register the SAME inbound peer-message subtypes.
 *
 * The peer router is composed twice: web builds its handler map in `web/v2/circleApp.js`
 * (`makePeerRouter({ handlers: { … } })`), mobile in `basis-mobile/src/screens/ChatScreen.js`
 * (`buildPeerWiring`). On 2026-08-29 one of them was wrong in a way nothing caught: a stale closure
 * gave every rail a null and the mobile router was never attached at all. The phone could send and
 * could not receive, and the UI painted perfectly the whole time.
 *
 * A subtype one shell routes and the other does not is the same class of defect one step smaller: a
 * message kind that lands on web and vanishes on the phone. This guard fails on ANY difference —
 * either direction — except the ones listed below with a reason.
 *
 * Since 2026-09-09 most of the answer is structural rather than checked: the five signed lanes and the
 * personal ones are built ONCE in `src/v2/circleLanes.js` and spread into both compositions, so they
 * cannot drift apart at all. What remains hand-written in each shell is what only that shell can
 * answer — bubbles, wizard stashes, the nearby room, the threads it paints — and that remainder is what
 * the comparison below covers. The first test is therefore the load-bearing one: it checks that both
 * shells actually spread the shared table, because a shell that stopped would lose every lane at once
 * and every other assertion here would still pass.
 *
 * Reading source rather than running it is deliberate: `src/screens/**` has no runtime test coverage
 * (docs/agent-notes-known-gotchas.md), and the composition is the thing that drifted.
 *
 * @vitest-environment node
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readPhoneCore } from '../support/phoneWiringSource.js';

const dir = (p) => fileURLToPath(new URL(p, import.meta.url));

const WEB    = readFileSync(dir('../../web/v2/circleApp.js'), 'utf8');
const MOBILE = readFileSync(dir('../../../basis-mobile/src/screens/ChatScreen.js'), 'utf8');

/**
 * Subtypes one shell routes ON PURPOSE that the other does not. Every entry needs a reason, and an
 * entry whose reason has expired must be removed (the test fails on a listed subtype that both shells
 * now route). Adding here is a decision about parity, not a way to make the test green.
 */
const KNOWN_DIFFERENCES = {
  // Mobile-only, from the retired `tasks-mobile` salvage: the peer-intro handshake has no web sender or receiver at
  // all (`circle-post` DID have a shared sender — realAgent fans it on postRequest — and web now receives it too; the
  // `help-with-*` card route was deleted 2026-10-19: the poster accepts on the request). Deleting it from mobile is the
  // parity move; until someone does, it is recorded here rather than hidden.
};

/** The handler-map region of each composition: from the router/builder start to `defaultHandler`. */
function region(src, startRe, endRe) {
  const a = src.search(startRe);
  if (a < 0) return '';
  const rest = src.slice(a);
  const b = rest.search(endRe);
  return b < 0 ? rest : rest.slice(0, b);
}

/**
 * Every subtype a handler map routes. Three declaration shapes exist in both files:
 *   'circle-x-broadcast': handler          — a literal key
 *   [SOME_CONSTANT]: handler               — an imported constant (compared by name)
 *   [thing.subtypes.request]: handler      — a catch-up pair (compared by the trailing member)
 */
function subtypesOf(block) {
  const out = new Set();
  for (const m of block.matchAll(/'([a-z0-9][a-z0-9-]{3,})'\s*:/g)) out.add(m[1]);
  for (const m of block.matchAll(/\[([A-Z_][A-Z0-9_]{3,})\]\s*:/g)) out.add(m[1]);
  for (const m of block.matchAll(/\[[\w.]+\.subtypes\.(\w+)\]\s*:/g)) out.add(`catchup:${m[1]}`);
  return out;
}

const LANES = readFileSync(dir('../../src/v2/circleLanes.js'), 'utf8');
/** The ONE inbound wiring (`src/v2/inboundWiring.js`): the handler map every shell composes, built once. */
const WIRING = readFileSync(dir('../../src/v2/inboundWiring.js'), 'utf8');
const BOX   = readFileSync(dir('../../bin/device-runner.mjs'), 'utf8');

// The web's block is its router plus its call of the shared inbound table (the map itself is added by `routedBy`).
const webBlock    = `${region(WEB, /const peerMessageRouter = makePeerRouter\(\{/, /\n\s*defaultHandler/)}\n${region(WEB, /buildInboundWiring\(\{/, /\n {6}\}\);/)}`;
// The phone's block is the screen's builder plus the phone's own composition it calls (src/core/phoneInboundWiring.js);
// the shared map (WIRING) is added by `routedBy` below, as for web.
const mobileScreenBlock = region(MOBILE, /const buildPeerWiring = useCallback/, /const defaultHandler/);
const PHONE_CORE = readPhoneCore();
const mobileBlock = /buildPhoneInboundWiring\(/.test(mobileScreenBlock) ? `${mobileScreenBlock}\n${PHONE_CORE}` : mobileScreenBlock;

describe('FITNESS — both shells route the same peer-message subtypes', () => {
  it('finds both compositions', () => {
    expect(webBlock.length, 'web: makePeerRouter({ handlers }) block').toBeGreaterThan(200);
    expect(mobileBlock.length, 'mobile: buildPeerWiring handler block').toBeGreaterThan(200);
  });

  it('both shells spread the SHARED lane table — the one thing nothing after it could catch', () => {
    // A shell that stopped spreading this would lose every signed lane in a single edit, and the
    // comparison below would go on passing, because it compares the two remainders to each other.
    const spreads = /\.\.\.\w*[Ll]anes\.handlers|buildInboundWiring\(/;
    expect(WIRING, 'the shared inbound wiring no longer spreads the lane table').toMatch(/\.\.\.\w*[Ll]anes\.handlers/);
    expect(webBlock,    'web no longer spreads the lane table').toMatch(spreads);
    expect(mobileBlock, 'mobile no longer spreads the lane table').toMatch(spreads);
    expect(WEB,    'web builds neither the lane table nor the shared wiring').toMatch(/buildCircleLanes|buildInboundWiring/);
    expect(MOBILE, 'mobile builds neither the lane table nor the shared wiring').toMatch(/buildCircleLanes|buildInboundWiring/);
  });

  it('a REPORT is received through the shared table on every shell, the box included — never a shell\'s own route', () => {
    // reports are signed statements on the governance rail; a shell's own unsigned route would bypass the rail's rule
    expect(subtypesOf(LANES).has('circle-report-broadcast'), 'the shared lane table routes reports').toBe(true);
    expect(subtypesOf(webBlock).has('circle-report-broadcast'), 'web routes reports itself').toBe(false);
    expect(subtypesOf(mobileBlock).has('circle-report-broadcast'), 'mobile routes reports itself').toBe(false);
    expect(subtypesOf(WIRING).has('circle-report-broadcast'), 'the shared wiring routes reports itself').toBe(false);
    expect(BOX, 'the box no longer composes the shared table').toMatch(/buildInboundWiring\(/);
  });

  /** What a composition routes: its own block, plus the shared wiring's map when it builds through it. */
  const routedBy = (block) => new Set([...subtypesOf(block), ...(/buildInboundWiring\(/.test(block) ? subtypesOf(WIRING) : [])]);
  const web = routedBy(webBlock);
  const mobile = routedBy(mobileBlock);

  it('routes on mobile everything web routes', () => {
    const missing = [...web].filter((s) => !mobile.has(s) && !KNOWN_DIFFERENCES[s]);
    expect(missing, 'subtypes web routes that mobile does NOT — a message kind that vanishes on the phone').toEqual([]);
  });

  it('routes on web everything mobile routes', () => {
    const missing = [...mobile].filter((s) => !web.has(s) && !KNOWN_DIFFERENCES[s]);
    expect(missing, 'subtypes mobile routes that web does NOT').toEqual([]);
  });

  it('keeps the known-differences list honest (an entry both shells now route must be removed)', () => {
    const stale = Object.keys(KNOWN_DIFFERENCES).filter((s) => web.has(s) && mobile.has(s));
    expect(stale, 'listed as a difference, but both shells route it now').toEqual([]);
    const phantom = Object.keys(KNOWN_DIFFERENCES).filter((s) => !web.has(s) && !mobile.has(s));
    expect(phantom, 'listed as a difference, but neither shell routes it').toEqual([]);
  });

  it('is comparing real sets, not empty ones', () => {
    // The shared table carries the lanes; each shell's own block carries its own answers. Both have to
    // be non-trivial, or this file is asserting nothing at all.
    // Counted by SHAPE, not by lane: the shared table writes the catch-up trio once and reuses it for
    // every lane, which is the deduplication that made it worth extracting. So name the lanes instead.
    const shared = subtypesOf(LANES);
    for (const lane of ['CHAT_STATEMENT_BROADCAST', 'KEY_STATEMENT_BROADCAST', 'ITEMS_BROADCAST',
                        'MEMBERSHIP_BROADCAST', 'GRANTS_BROADCAST', 'circle-report-broadcast']) {
      expect(shared.has(lane), `the shared lane table no longer routes ${lane}`).toBe(true);
    }
    expect([...shared].filter((x) => x.startsWith('catchup:')).length,
      'the shared table routes no catch-up at all — an offline device would never converge').toBeGreaterThan(1);
    expect(web.size,    'subtypes the web shell answers itself').toBeGreaterThan(8);
    expect(mobile.size, 'subtypes the mobile shell answers itself').toBeGreaterThan(8);
  });
});

describe('FITNESS — the box builds its inbound table through the shared module', () => {
  // The box had a router of its own with its own copies of the entries, so a check added to the shared table (who may
  // write, the refusal log) reached both painting shells and not the box, the device that is always on.
  const boxTable = region(BOX, /buildInboundWiring\(\{/, /\n\s*defaultHandler/);
  it('composes the shared table', () => { expect(boxTable.length, 'the box does not call buildInboundWiring').toBeGreaterThan(200); });
  it('constructs none of the shared handlers itself: only its own doors stand beside the table', () => {
    const own = [...BOX.matchAll(/\b(makeHandle[A-Z]\w*|makeCircle\w*PeerHandler|buildCircleLanes|circleMediaDoors)\(/g)].map((m) => m[1]);
    expect(own, 'handlers the box still builds itself').toEqual([]);
  });
});

describe('FITNESS — the phone builds its inbound wiring through the shared module, never in a screen', () => {
  // A handler map inside a SCREEN is logic in a shell (invariant 1) and a third copy of what web and the box compose
  // (invariant 3). The phone's screen hands the shared wiring its paint callbacks and builds no handler of its own.
  const OWN_HANDLER = /\b(makeHandle[A-Z]\w*|makeCircle\w*PeerHandler|buildCircleLanes)\(/g;
  it('ChatScreen builds through the phone composition, and that through the shared map', () => {
    // the phone's composition sits in src/core so the Node harness boots the SAME wiring the screen attaches
    expect(mobileScreenBlock, 'ChatScreen does not build through src/core/phoneInboundWiring.js').toMatch(/buildPhoneInboundWiring\(/);
    expect(PHONE_CORE, 'the phone composition does not build through src/v2/inboundWiring.js').toMatch(/buildInboundWiring\(/);
  });
  it('the phone constructs no inbound handler itself (the default chat bubble is the one exception)', () => {
    const own = [...mobileBlock.matchAll(OWN_HANDLER)].map((m) => m[1]).filter((n) => n !== 'makeHandleChatMessage');
    expect(own, 'handlers the phone still builds itself — move them into the shared wiring').toEqual([]);
  });
  it('the phone composition takes the screen\'s paint and imports no screen code', () => {
    // a React Native import here would stop the Node harness from booting it — and would be paint in the wrong place
    expect(PHONE_CORE).not.toMatch(/from 'react-native'|from 'react'|\/screens\//);
  });
});
