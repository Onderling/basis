/**
 * Fitness — the Nearby room is BOUND on both shells.
 *
 * Found 2026-08-30 on the phone: every room module existed and the controller took them as dependencies,
 * but neither shell passed them, so asking, cards, chat and invites returned `no-channel`. This pins the
 * hand-over: both shells spread the binding's `screenDeps()` into `createNearbyScreen` and its `handlers`
 * into their peer router, and the binding claims every room subtype.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createNearbyRoomBinding, NEARBY_ROOM_SUBTYPES } from '../../src/v2/nearbyRoomBinding.js';
import { phoneWiringSource } from '../support/phoneWiringSource.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const read = (rel) => readFileSync(path.join(HERE, rel), 'utf8');

describe('the Nearby room reaches both shells', () => {
  it('the binding claims every room subtype', () => {
    const b = createNearbyRoomBinding({ sendPeerMessage: async () => {} });
    for (const s of NEARBY_ROOM_SUBTYPES) expect(typeof b.handlers[s]).toBe('function');
    expect(NEARBY_ROOM_SUBTYPES).toEqual(['nearby-ask', 'nearby-answer', 'nearby-card', 'nearby-chat', 'nearby-invite', 'nearby-presence', 'nearby-reach']);
  });

  it('web: the screen gets screenDeps() and the peer router spreads handlers', () => {
    const src = read('../../web/v2/circleApp.js');
    expect(src).toMatch(/createNearbyScreen\(\{\s*\.\.\.\(ensureNearbyRoom\(\)\?\.screenDeps\(\)/);
    // spread through the block check (the room is direct contact: a block refuses them): by the shared inbound wiring,
    // which the web hands the room
    if (/buildInboundWiring\(/.test(src)) {
      expect(src).toMatch(/nearbyRoom: ensureNearbyRoom\(agent\)/);
      expect(read('../../src/v2/inboundWiring.js')).toMatch(/\.\.\.blockedAll\([^\n]*nearbyRoom\?\.handlers \?\? \{\}\)/);
    } else expect(src).toMatch(/\.\.\.blockedAll\([^\n]*ensureNearbyRoom\(agent\)\?\.handlers \?\? \{\}\)/);
    // an answer reaches the screen through screenDeps (the shared controller re-reads), and opens no thread
    expect(src).not.toMatch(/openNearbyThread\(/);
  });

  it('both shells offer the invite-into-the-room door next to the QR (PLAN-nearby §5)', () => {
    expect(read('../../web/v2/circleApp.js')).toMatch(/announceInvite\(\{ uri: r\.uri, circleId/);
    expect(read('../../../basis-mobile/src/screens/v2/CircleLauncherScreen.js')).toMatch(/nearbyRoom\?\.announceInvite\?\.\(\{/);
  });

  it('both shells say the announce\'s answer through announceInviteText, and neither picks its words itself', () => {
    // a shell that chose the words had two refusals for three causes: a device outside the room read "0 of 2" (2026-12-07)
    for (const src of [read('../../web/v2/circleApp.js'), read('../../../basis-mobile/src/screens/v2/CircleLauncherScreen.js')]) {
      expect(src).toMatch(/announceInviteText\(/);
      expect(src, 'the invite with no relay says so, in the shared words').toMatch(/announceReachNote\(/);
      expect(src).not.toMatch(/circle\.invite\.announce_nearby_needs_point/);
      expect(src).not.toMatch(/circle\.invite\.announce_nearby_(done|nobody|failed|not_in_room)/);
    }
  });

  it('mobile: the bundle builds the binding, the host spreads screenDeps(), the router spreads handlers', () => {
    const bundle = read('../../../basis-mobile/src/core/agentBundle.js');
    expect(bundle).toMatch(/createNearbyRoomBinding\(\{/);
    expect(bundle).toMatch(/^\s+nearbyRoom,$/m);
    const host = read('../../../basis-mobile/src/screens/v2/CircleLauncherScreen.js');
    expect(host).toMatch(/createNearbyScreen\(\{\s*\.\.\.\(bundle\?\.nearbyRoom\?\.screenDeps\?\.\(\)/);
    expect(host).not.toMatch(/openNearbyThread\(/);
    // the phone's router spreads the room's handlers itself, or hands the room to the shared inbound wiring, which
    // spreads them (read through the phone's whole composition: screen → src/core → the shared map)
    const router = phoneWiringSource();
    if (/buildInboundWiring\(/.test(router)) {
      expect(router).toMatch(/nearbyRoom: bundle\?\.nearbyRoom/);
      expect(router).toMatch(/\.\.\.blockedAll\([^\n]*nearbyRoom\?\.handlers \?\? \{\}\)/);
    } else expect(router).toMatch(/\.\.\.\(bundle\?\.nearbyRoom\?\.handlers \?\? \{\}\)/);
  });
});
