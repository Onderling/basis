/**
 * THE INBOUND WIRING — the one handler map every shell composes (src/v2/inboundWiring.js).
 *
 * What it must hold: the lane table untouched (no entry of its own may shadow a lane's), an entry only where its
 * dependency or hook is given (absent stays absent, as a shell that never registered the subtype), and a peer's file
 * or post reply handed to the shell's one thread hook in the shape each handler delivered before.
 *
 * @vitest-environment node
 */
import { describe, it, expect, vi } from 'vitest';
import { buildInboundWiring } from '../../src/v2/inboundWiring.js';

const contactChannel = {
  subtypes: { out: 'contact-msg', in: 'contact-reply' },
  replyHandler: (fn) => (from, p) => fn(p),
  messageHandler: (fn) => (from, p) => fn(p),
};
const every = () => ({
  contactChannel, onContactReply: vi.fn(),
  pendingRedeems: new Map(),
  applyIncomingReceipt: vi.fn(),
  nearbyRoom: { handlers: { 'nearby-chat': () => {} }, onReceipt: vi.fn() },
  recipe: { pendingStore: { set: vi.fn() } },
  calendar: { addMainBubble: vi.fn() },
  deliverToContactThread: vi.fn(),
  sharedWithMeStore: { add: vi.fn() },
  govRail: { ingest: vi.fn() },
});

describe('the inbound wiring', () => {
  it('with nothing but an agent: the lane table plus the join handshake and the address announce, nothing else', () => {
    const { handlers, lanes } = buildInboundWiring({ agent: {}, callSkill: vi.fn() });
    for (const k of Object.keys(lanes.handlers)) expect(handlers[k], `lane entry ${k}`).toBe(lanes.handlers[k]);
    const own = Object.keys(handlers).filter((k) => !(k in lanes.handlers)).sort();
    expect(own).toEqual(['circle-address-announce', 'group-redeem-request']);
  });

  it('with every hook: every shared entry is there', () => {
    const { handlers } = buildInboundWiring({ agent: {}, callSkill: vi.fn(), ...every() });
    for (const k of ['contact-msg', 'contact-reply', 'group-redeem-request', 'group-redeem-response', 'circle-address-announce',
      'delivery-receipt', 'circle-recipe-broadcast', 'calendar-invite',
      'calendar-rsvp', 'calendar-cancel', 'file-share', 'chat-message', 'shared-copy', 'circle-governance-broadcast', 'nearby-chat']) {
      expect(typeof handlers[k], k).toBe('function');
    }
  });

  it('a shell that keeps no peer\'s file (the box) has the post reply without the file entry', () => {
    const { handlers } = buildInboundWiring({ agent: {}, callSkill: vi.fn(), ...every(), peerFiles: false });
    expect(typeof handlers['chat-message']).toBe('function');
    expect(handlers['file-share']).toBeUndefined();
  });

  it('a refused message is noted where the shell says, by its subtype', async () => {
    const noted = [];
    const { handlers } = buildInboundWiring({ agent: {}, callSkill: vi.fn(), ...every(), refusedAt: (lane) => (why) => noted.push([lane, why]) });
    await handlers['circle-recipe-broadcast']('addr:stranger', { subtype: 'circle-recipe-broadcast', circleId: 'c1', msgId: 'm1', ts: 1, recipe: { version: 1 } });
    expect(noted).toEqual([['circle-recipe-broadcast', 'not-a-member']]);
  });

  // A broadcast at the person key is judged by no circle door on the wire, so these doors ask the member check the circle
  // door agrees with (`memberRowAtTheDoor`): a key it refuses (a retiring row's canonical key, circleSenderAuthorization.js)
  // keeps no recipe, no file, and is answered no file, even though the plain roster lookup still names its row.
  it('the recipe and circle-file doors refuse what the circle door refuses, whatever the plain roster lookup says', async () => {
    const LOST = 'anna-canonical'; const row = { webid: 'anna' };
    const agent = {
      isMemberOf: async () => true, memberRowOf: async () => row,
      memberRowAtTheDoor: async (cid, addr) => (addr === LOST ? null : row),
    };
    const blobs = { get: vi.fn(async () => 'sealed-bytes'), put: vi.fn(async () => {}), list: vi.fn(async () => []) };
    const noted = []; const pendingStore = { set: vi.fn() };
    const { handlers } = buildInboundWiring({ agent, callSkill: vi.fn(async () => ({})), recipe: { pendingStore }, circleMedia: { blobs },
      refusedAt: (lane) => (why) => noted.push([lane, why]) });
    await handlers['circle-recipe-broadcast'](LOST, { subtype: 'circle-recipe-broadcast', circleId: 'c1', msgId: 'm1', ts: 1, recipe: { version: 1 } });
    await handlers['circle-media-bytes'](LOST, { subtype: 'circle-media-bytes', circleId: 'c1', msgId: 'm2', ts: 1, key: 'k1abcdefgh', sealed: 'x' });
    await handlers['circle-media-request'](LOST, { subtype: 'circle-media-request', circleId: 'c1', msgId: 'm3', ts: 1, key: 'k1abcdefgh', digest: 'x' });
    expect(noted).toEqual([['circle-recipe-broadcast', 'not-a-member'], ['circle-media-bytes', 'not-a-member'], ['circle-media-request', 'not-a-member']]);
    expect(pendingStore.set).not.toHaveBeenCalled();
    expect(blobs.put).not.toHaveBeenCalled();
    // the member the door admits: the recipe is kept
    await handlers['circle-recipe-broadcast']('anna-next', { subtype: 'circle-recipe-broadcast', circleId: 'c1', msgId: 'm4', ts: 1, recipe: { version: 1 } });
    expect(pendingStore.set).toHaveBeenCalledTimes(1);
  });

  it('no entry of its own shadows a lane entry, whatever is passed', () => {
    const { handlers, lanes } = buildInboundWiring({ agent: {}, callSkill: vi.fn(), ...every() });
    for (const k of Object.keys(lanes.handlers)) expect(handlers[k], `lane entry ${k} was replaced`).toBe(lanes.handlers[k]);
  });

  it('the delivery receipt reaches the room and the reducer, in that order of arguments', async () => {
    const hooks = every();
    const { handlers } = buildInboundWiring({ agent: {}, callSkill: vi.fn(), ...hooks });
    await handlers['delivery-receipt']('addr:bea', { msgId: 'm1' });   // a direct door: it asks the block list first
    expect(hooks.nearbyRoom.onReceipt).toHaveBeenCalledWith('addr:bea', { msgId: 'm1' });
    expect(hooks.applyIncomingReceipt).toHaveBeenCalledWith({ msgId: 'm1' }, 'addr:bea');
  });

  it('the noticeboard landing hook is set only when asked', () => {
    const agent = { setNoticeboardLandedHook: vi.fn() };
    buildInboundWiring({ agent, callSkill: vi.fn() });
    expect(agent.setNoticeboardLandedHook).not.toHaveBeenCalled();
    buildInboundWiring({ agent, callSkill: vi.fn(), noticeboardLanded: true });
    expect(agent.setNoticeboardLandedHook).toHaveBeenCalledTimes(1);
  });

  it('the door is asked about the PERSON behind the address (a calendar invite, a shared copy), as the file door asks', async () => {
    // someone I wrote to first is known by their person id (the thread's), not by the address a turn arrives on
    const asked = [];
    const channel = { ...contactChannel, knownSender: (contactId, fromAddr) => { asked.push([contactId, fromAddr]); return contactId === 'person-mila'; } };
    const agent = { identityOfAddress: (a) => (a === 'addr-mila' ? 'person-mila' : a) };
    const callSkill = vi.fn(async () => ({ ok: true }));
    const shared = { add: vi.fn(async () => []) };
    const { handlers } = buildInboundWiring({ agent, callSkill, contactChannel: channel, calendar: { addMainBubble: vi.fn() }, sharedWithMeStore: shared });
    await handlers['calendar-invite']('addr-mila', { event: { id: 'e1', title: 'Eten', startsAt: '2026-12-05T18:00:00Z' } });
    await handlers['shared-copy']('addr-mila', { sealed: { ct: 'x' }, itemMeta: {} });
    expect(asked[0], 'the person, then the address it came on').toEqual(['person-mila', 'addr-mila']);
    expect(callSkill).toHaveBeenCalledWith('calendar', 'addEvent', expect.objectContaining({ id: 'e1' }));
    expect(shared.add).toHaveBeenCalled();
  });
});
