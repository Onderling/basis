/**
 * WHAT A STRANGER'S MESSAGE CAN WRITE ON MY DEVICE (the decision of 2026-11-12: someone not chosen may not write first;
 * a file or a threaded answer from someone not known is not kept). A booted real agent, the shared inbound table composed
 * over it as the phone composes it (`buildInboundWiring`), and every DIRECT subtype of that table delivered from a key
 * this device has never seen. Only the request store and the refusal log may change: no calendar event, no attendee
 * status, no cancellation, nothing in "shared with me", no pending recipe, no bubble.
 *
 * The envelope to my own (person) address is not circle-scoped, so the wire's sender authorization lets it pass: each
 * entry's own check is the only check, and this test is where they are held together.
 *
 * @vitest-environment node
 */
import { describe, it, expect, afterAll } from 'vitest';
import { bootRealAgentNode, createCircle, connectNodesOverBus, pairCircle, until } from '../support/pairRealAgents.js';
import { makeCircleRecipePeerHandler } from '../../src/v2/circleRecipeReceiver.js';
import { deriveCircleAddress, signCircleLinkFromSeed } from '@onderling/core';
import { makeCircleAddressAnnouncePeerHandler } from '../../src/v2/circleAddressAnnounce.js';
import { buildInboundWiring } from '../../src/v2/inboundWiring.js';
import { DIRECT_SUBTYPES } from '../../src/v2/directDoors.js';

const QUIET = { info() {}, warn() {}, error() {}, debug() {} };
const STRANGER = 'f'.repeat(64);
const SOON = () => new Date(Date.now() + 86_400_000).toISOString();

/** A well-formed payload for each direct subtype a stranger could send (a new direct entry needs its row here). */
const payloads = (mine) => ({
  'calendar-invite': { event: { id: 'ev-from-a-stranger', title: 'Koffie', startsAt: SOON() } },
  'calendar-rsvp':   { eventId: mine, response: 'accepted' },
  'calendar-cancel': { eventId: mine, title: 'Tandarts' },
  'shared-copy':     { sealed: { ct: 'x' }, itemMeta: { sourceType: 'note' }, from: 'someone-I-know' },
  'file-share':      { subtype: 'file-share', fileName: 'a.txt', mimeType: 'text/plain', bytes: 'aGk=', messageId: 'f1' },
  'chat-message':    { subtype: 'chat-message', body: 'hoi', threadId: 'main', messageId: 'c1' },
  'delivery-receipt': { msgId: 'not-mine' },
  'group-redeem-response': { requestId: 'nobody-asked' },
});

/** One event as the snapshot reads it (a cancelled event is kept, soft-deleted): `{state, rsvp}`, or null. */
const snapshot = async (callSkill, id) => {
  const r = await callSkill('calendar', 'getEventSnapshot', { id });
  return r?.ok && r.event?.id === id ? r.event : null;
};
const answers = (ev) => Object.keys(ev?.rsvp ?? {}).length ? ev.rsvp : null;
const events = async (callSkill) => {
  const r = await callSkill('calendar', 'listEvents', { includeCancelled: true });
  const list = r?.events ?? r?.items ?? (Array.isArray(r) ? r : []);
  return list;
};

describe('a stranger writes nothing on my device but a request', () => {
  let me = null;
  afterAll(async () => { await me?.agent?.stop?.(); });

  it('every direct entry of the shared table, from a key never seen: only the request store may change', async () => {
    me = await bootRealAgentNode('me', { contactChannel: true });
    const callSkill = (app, op, args) => me.agent.callSkill(app, op, args);
    const added = await callSkill('calendar', 'addEvent', { title: 'Tandarts', when: SOON(), 'attendees-addr': 'a'.repeat(64) });
    const mine = added?.itemId ?? added?.id ?? added?.event?.id ?? (await events(callSkill))[0]?.id;
    expect(mine, 'my own event exists').toBeTruthy();

    const recipes = []; const shared = []; const bubbles = []; const thread = [];
    const { handlers } = buildInboundWiring({
      agent: me.agent, callSkill, logger: QUIET,
      contactChannel: me.contactThreadChannel,
      pendingRedeems: new Map(),
      applyIncomingReceipt: () => {},
      recipe: { pendingStore: { set: async (cid) => { recipes.push(cid); } } },
      calendar: { addMainBubble: (b) => bubbles.push(b) },
      deliverToContactThread: (t) => thread.push(t),
      sharedWithMeStore: { add: async (e) => { shared.push(e); return shared; } },
    });

    const table = payloads(mine);
    const direct = Object.keys(handlers).filter((k) => DIRECT_SUBTYPES.includes(k) && !k.startsWith('nearby-')
      && !['contact-msg', 'contact-reply', 'group-redeem-request'].includes(k));   // the door's own tests; the code
    expect(direct.filter((k) => !(k in table)), 'a direct entry with no stranger payload here').toEqual([]);

    for (const k of direct) await handlers[k](STRANGER, table[k], { to: me.agent.identity?.pubKey ?? null });
    // a circle subtype too: a recipe for a circle I am not in, from a key on no roster of mine
    await handlers['circle-recipe-broadcast']?.(STRANGER, { subtype: 'circle-recipe-broadcast', circleId: 'c-not-mine', msgId: 'm1', ts: Date.now(), recipe: { name: 'x' } });
    await new Promise((r) => setTimeout(r, 50));

    expect(await snapshot(callSkill, 'ev-from-a-stranger'), 'an invite from a stranger is not kept').toBeNull();
    const ev = await snapshot(callSkill, mine);
    expect(ev, 'my event is still there to read').toBeTruthy();
    expect(ev.state, 'a stranger does not cancel my event').toBe('open');
    expect(answers(ev), 'a stranger answers no invitation of mine').toBeNull();
    expect(shared, 'nothing lands in "shared with me"').toEqual([]);
    expect(recipes, 'no pending recipe').toEqual([]);
    expect(bubbles, 'no bubble').toEqual([]);
    expect(thread, 'no thread turn').toEqual([]);
  }, 30_000);

  it('the senders the event names still write: a known organiser invites and cancels; an invited person passes the answer check', async () => {
    const node = await bootRealAgentNode('host', { contactChannel: true });
    try {
      const callSkill = (app, op, args) => node.agent.callSkill(app, op, args);
      const FRIEND = 'b'.repeat(64); const GUEST = 'a'.repeat(64);
      const { handlers } = buildInboundWiring({
        agent: node.agent, callSkill, logger: QUIET,
        contactChannel: { subtypes: { out: 'contact-msg', in: 'contact-reply' }, replyHandler: () => () => {}, messageHandler: () => () => {}, knownSender: (c) => c === FRIEND },
        calendar: { addMainBubble: () => {} },
      });
      await handlers['calendar-invite'](FRIEND, { event: { id: 'ev-friend', title: 'Eten', startsAt: SOON() } });
      expect(await snapshot(callSkill, 'ev-friend'), 'a known sender\'s invite is kept').toBeTruthy();
      await handlers['calendar-cancel'](STRANGER, { eventId: 'ev-friend' });
      expect((await snapshot(callSkill, 'ev-friend')).state, 'someone else cannot cancel it').toBe('open');
      await handlers['calendar-cancel'](FRIEND, { eventId: 'ev-friend' });
      expect((await snapshot(callSkill, 'ev-friend')).state, 'the organiser who invited me can').toBe('cancelled');

      const added = await callSkill('calendar', 'addEvent', { title: 'Borrel', when: SOON(), 'attendees-addr': GUEST });
      const mine = added?.itemId ?? added?.id ?? (await events(callSkill)).find((e) => e.title === 'Borrel')?.id;
      await handlers['calendar-rsvp'](FRIEND, { eventId: mine, response: 'accepted' });
      expect(answers(await snapshot(callSkill, mine)), 'a known contact I did not invite does not answer').toBeNull();
      // the sender check answers by the wire's sender (a person's own agenda does not yet keep a peer's answer at all:
      // its write is refused further on, so what is held here is the check, not the landing)
      expect(await callSkill('calendar', 'rsvpAccept', { id: mine, actor: FRIEND, from: FRIEND }), 'not invited').toMatchObject({ ok: false, error: 'not-invited' });
      const invited = await callSkill('calendar', 'rsvpAccept', { id: mine, actor: GUEST, from: GUEST }).catch((e) => ({ thrown: String(e?.message ?? e) }));
      expect(invited?.error, 'the person I invited passes the check').not.toBe('not-invited');
      await handlers['calendar-cancel'](GUEST, { eventId: mine });
      expect((await snapshot(callSkill, mine)).state, 'a guest does not cancel my own event').toBe('open');
    } finally { await node.agent?.stop?.(); }
  }, 30_000);

  it('an address announced for my circle by a key that is not in it, proven by its own key: no row is made for it', async () => {
    const node = await bootRealAgentNode('founder', { contactChannel: true });
    try {
      const { groupId } = await createCircle(node, { groupId: 'c-announce' });
      const seed = new Uint8Array(32).fill(9);
      const circleAddress = deriveCircleAddress(seed, groupId);
      const announce = makeCircleAddressAnnouncePeerHandler({ agent: node.agent, logger: QUIET });
      await announce(STRANGER, { subtype: 'circle-address-announce', circleId: groupId, announcements: [{
        circleId: groupId, memberWebid: STRANGER, circleAddress, circleAddressProof: signCircleLinkFromSeed(seed, groupId, groupId, circleAddress, STRANGER),
      }] });
      const rows = (await node.agent.callSkill('pinboard', 'listGroupMembers', { groupId }))?.members ?? [];
      const named = rows.filter((r) => [r.webid, r.pubKey, r.redeemedBy, r.circleAddress].includes(STRANGER) || r.circleAddress === circleAddress);
      expect(named, 'a stranger announced themselves onto my roster').toEqual([]);
    } finally { await node.agent?.stop?.(); }
  }, 30_000);

  it('a new address for an existing member, proven only by its own key: the member\'s row is unchanged', async () => {
    // the address proof is signed by the ADDRESS's key, so anyone can mint one naming any member; only the member's own
    // key (the row's member key) may give an existing row a new address
    const anna = await bootRealAgentNode('anna');
    const bram = await bootRealAgentNode('bram');
    try {
      await connectNodesOverBus([anna, bram]);
      const { groupId } = await pairCircle(anna, bram, { groupId: 'c-bram', handle: 'bram' });
      const rowOf = async () => ((await anna.agent.callSkill('pinboard', 'listGroupMembers', { groupId }))?.members ?? [])
        .find((r) => r.webid === bram.agent.identity?.chat?.pubKey || r.webid === bram.pubKey) ?? null;
      const before = await rowOf();
      expect(before, 'bram is on anna\'s roster').toBeTruthy();
      const seed = new Uint8Array(32).fill(7);
      const circleAddress = deriveCircleAddress(seed, groupId);
      const announce = makeCircleAddressAnnouncePeerHandler({ agent: anna.agent, logger: QUIET });
      await announce(STRANGER, { subtype: 'circle-address-announce', circleId: groupId, announcements: [{
        circleId: groupId, memberWebid: before.webid, circleAddress, circleAddressProof: signCircleLinkFromSeed(seed, groupId, groupId, circleAddress, before.webid),
      }] });
      const after = await rowOf();
      expect(after.circleAddress, 'the stranger moved bram\'s primary address').toBe(before.circleAddress);
      expect([after.circleAddress, ...(after.circleAddresses ?? []).map((x) => x?.address ?? x)], 'the stranger\'s address is on bram\'s row').not.toContain(circleAddress);
    } finally { await anna.agent?.stop?.(); await bram.agent?.stop?.(); }
  }, 60_000);

  it('a real member\'s recipe broadcast still lands: the sender the wire names is on the circle\'s roster here', async () => {
    const anna = await bootRealAgentNode('anna');
    const bea = await bootRealAgentNode('bea');
    try {
      await connectNodesOverBus([anna, bea]);
      const { groupId } = await pairCircle(anna, bea, { groupId: 'c-recipe', handle: 'bea' });
      await anna.agent.callSkill('pinboard', 'broadcastCircleRecipe', { groupId, recipe: { name: 'Ochtend' }, msgId: 'r-1' });
      // bea's harness router has no recipe entry: the envelope lands in `received` with the sender the wire names
      const got = await until(() => bea.received.find((r) => (r.payload?.subtype ?? r.payload?.parts?.[0]?.data?.subtype) === 'circle-recipe-broadcast') ?? null, { timeout: 8000, step: 50 });
      expect(got, 'the broadcast reached bea').toBeTruthy();
      const payload = got.payload?.subtype ? got.payload : got.payload.parts[0].data;
      const kept = [];
      const handle = makeCircleRecipePeerHandler({ pendingStore: { set: async (cid) => { kept.push(cid); } }, logger: QUIET,
        isMember: (cid, addr) => bea.agent.isMemberOf(cid, addr) });
      await handle(got.from, payload);
      expect(kept, `a member's broadcast (from ${String(got.from).slice(0, 8)}) is kept`).toEqual([groupId]);
    } finally { await anna.agent?.stop?.(); await bea.agent?.stop?.(); }
  }, 60_000);
});
