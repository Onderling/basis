/**
 * wireChat — peer-to-peer chat over `agent.transport.sendOneWay`.
 *
 * **2026-05-08:** lifted from `apps/pinboard/src/chat/wireChat.js`
 * (Tasks V1 = rule-of-two consumer per
 * `Project Files/Pinboard/migration-tasks-v1-lifts-2026-05-08.md`).
 * Pinboard's wireChat.js is now a thin shim that pre-binds Pinboard's
 * envelope-type + Phase 39 attachment helpers.
 *
 * Originally Pinboard V1 Phase 14 (2026-05-06).
 *
 * Wire shape (the DataPart's `data` field):
 *
 *   {
 *     type:         'p2p-chat' | 'pinboard-chat' (legacy),
 *     subtype:      'chat-message' | 'reveal-request' | 'reveal-accept'
 *                    | 'broadcast-post'
 *     threadId:     <string>,           // typically the originating post's id
 *     body:         <string>,           // user-typed message body (subtype: chat-message)
 *     fromWebid:    <string>,
 *     fromStableId: <string | null>,
 *     sentAt:       <ms epoch>,
 *   }
 *
 * Idempotency / dedup: each chat-message also carries a `nonce`
 * (random base64url) so receiver storage can dedupe on resend /
 * relay-replay.  Persistence happens through `item-store`, so chat
 * threads survive restarts and sync to the pod when one is wired.
 *
 * **Envelope types.** New deployments emit `'p2p-chat'`; readers
 * accept BOTH `'p2p-chat'` (new) AND `'pinboard-chat'` (legacy) by
 * default so a mixed-version network keeps working. Apps tweak via
 * `emitEnvelopeType` + `acceptedEnvelopeTypes` constructor args.
 *
 * **Attachments** are not this substrate's: a post's attachment is sealed behind its circle's media gateway, and the
 * wire carries only the sealed pointer.
 */

import nacl from 'tweetnacl';
import { createAddressedDeliver } from '@onderling/item-store';

/** Default envelope type for outbound messages. */
const DEFAULT_EMIT_ENVELOPE_TYPE = 'p2p-chat';

/** Default accepted envelope types (new + legacy). */
const DEFAULT_ACCEPTED_ENVELOPE_TYPES = Object.freeze(['p2p-chat', 'pinboard-chat']);

function dataArgsOf(parts) {
  if (!Array.isArray(parts)) return null;
  const dp = parts.find((p) => p?.type === 'DataPart');
  return dp?.data ?? null;
}

/** Generate a fresh nonce (base64url 12 bytes — short, dedup-only). */
function freshNonce() {
  const bytes = nacl.randomBytes(12);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
  const std = (typeof btoa === 'function')
    ? btoa(bin)
    : Buffer.from(bytes).toString('base64');
  return std.replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

/**
 * Wire a chat handler onto the agent.  Returns a controller with
 * `send(...)` for outbound + `detach()` to stop listening.
 *
 * @param {object} args
 * @param {import('@onderling/core').Agent} args.agent
 * @param {import('@onderling/item-store').ItemStore} args.itemStore
 * @param {import('@onderling/identity-resolver').MemberMap} args.members
 * @param {Set<string>} args.muted             local mute set (stableIds + webid fallbacks)
 * @param {string} args.localActor             my webid
 * @param {string | null} args.localStableId   my stableId (from agent.identity.stableId)
 */
export function wireChat({
  agent, itemStore, members, contacts = null, muted, metrics, localActor, localStableId,
  // Connectivity Phase 2 / Wave B — host-injected hold-forward sender (basis's
  // `sa.peer.sendTo(..., {guarantee:'hold-forward'})`). When wired, a 1:1 DM to a
  // briefly-offline peer is HELD locally and flushed on reconnect (the offline-ladder
  // rung-1), the same reliable choke circle broadcasts already ride. `sa.peer.sendTo`
  // passes the wire straight to `tx.sendOneWay`, so the payload is byte-identical to the
  // bare-transport path. Absent → the bare per-peer transport (unchanged: an unreachable
  // peer soft-fails). See `send` below.
  reliableSend   = null,
  // Phase 6 substrate parameters (Tasks V1 lift):
  emitEnvelopeType      = DEFAULT_EMIT_ENVELOPE_TYPE,
  acceptedEnvelopeTypes = DEFAULT_ACCEPTED_ENVELOPE_TYPES,
  // "a post matches what I offer", judged on this device against the drivers of the self I am in that circle — the
  // host's local closure (`(circleId, post) => Promise<boolean>`); absent = no offering match (contacts still count)
  matchesMine           = null,
}) {
  const acceptedSet = new Set(acceptedEnvelopeTypes);

  /** Track recently-seen nonces so resends don't duplicate items. */
  const seenNonces = new Set();

  // ── The shared addressed-send core (connectivity Phase 2, C3) ───────────────
  //
  // wireChat's outbound SEND + DEDUP route through the SAME `createAddressedDeliver` primitive that
  // `contactThreadChannel` uses, so the two 1:1 DM paths are ONE implementation. wireChat keeps only its own
  // concerns: the exact wire shape (`buildChatWire`, so `emitEnvelopeType` and every wire field stay
  // byte-identical) and the accepted-types / subtype handling on RECEIVE (`handleIncoming`, below). It persists no
  // turn: a DM's record is the contact thread the basis shells keep. The shared
  // `seenNonces` set is injected so send-side and receive-side dedup are one set.

  /** Project the outbound envelope onto wireChat's EXACT wire payload. */
  function buildChatWire(env) {
    const ex = (env && typeof env.extras === 'object' && env.extras) || {};
    const payload = {
      type:         emitEnvelopeType,
      subtype:      env.kind,
      threadId:     ex.threadId ?? null,
      body:         env.body ?? null,
      fromWebid:    env.author,
      fromStableId: ex.fromStableId ?? null,
      sentAt:       env.ts,
      nonce:        env.id,
      // Phase 39 — caller-supplied extra wire fields (`attachment` inline bytes, `attachments` fanout metadata, …).
      ...(ex.wireExtras && typeof ex.wireExtras === 'object' ? ex.wireExtras : {}),
      // the message's own type and subtype, after the extras: an extra of that name replaced them, and every receiver
      // dropped the message as one of a type it does not take (a fanned-out post carried its item's `type`)
      type:         emitEnvelopeType,
      subtype:      env.kind,
    };
    return { type: 'message', parts: [{ type: 'DataPart', data: payload }] };
  }

  const deliverCore = createAddressedDeliver({
    // The addressed send to ONE peer. Route per-peer via `agent.transportFor`
    // (using `agent.transport` directly would pick the primary slot and never
    // cross processes). Tag transport failures so `send()` can reproduce the
    // legacy `{ ok:false, reason:'transport: …' }` return WITHOUT swallowing a
    // later persist error (that still throws, as before).
    send: async (to, wire, sendOpts = null) => {
      try {
        // Prefer the host-injected hold-forward sender: a briefly-offline peer has the
        // DM HELD + flushed on reconnect (it returns `{held:true}` rather than throwing),
        // so the turn still persists locally and delivers later — the offline-ladder rung-1,
        // mirroring the circle-broadcast reliable choke. Absent → the bare per-peer transport
        // (`agent.transportFor(to).sendOneWay`), where an unreachable peer soft-fails as before.
        if (typeof reliableSend === 'function') {
          // `sendOpts.sendAs` — the self this turn is sent AS (a persona answering in its own circle); absent = the
          // device's general self, as before
          return await reliableSend(to, wire, { guarantee: 'hold-forward', ...(sendOpts?.sendAs ? { sendAs: sendOpts.sendAs } : {}), ...(sendOpts?.circleId ? { circleId: sendOpts.circleId } : {}) });
        }
        // without the host's sender there is no way to speak as another self: refuse rather than send as the general one
        if (sendOpts?.sendAs) throw new Error('cannot send as another self without the host sender');
        const t = await agent.transportFor(to);
        return await t.sendOneWay(to, wire);
      } catch (err) {
        const e = new Error(`transport: ${err?.message ?? err}`);
        e.__wireChatTransport = true;
        throw e;
      }
    },
    toWire:  buildChatWire,
    // no item store: a DM turn is not kept here — the basis shells' chat door lands it in the contact thread
    seenNonces,
    localActor,
    localStableId,
  });

  async function handleIncoming({ from: fromPubKey, parts }) {
    const data = dataArgsOf(parts);
    if (!data || !acceptedSet.has(data.type)) return;

    // Mute filter: drop messages from muted peers.  Mute set holds
    // stableIds (preferred) or webids (back-compat); check both.
    if (muted) {
      if (data.fromStableId && muted.has(data.fromStableId)) return;
      if (data.fromWebid    && muted.has(data.fromWebid))    return;
    }

    // Dedup on nonce.
    if (data.nonce && seenNonces.has(data.nonce)) return;
    if (data.nonce) seenNonces.add(data.nonce);

    // a 1:1 chat turn is not kept here: the basis shells' chat door lands it in the contact thread (and records who
    // answered a post), so this receiver holds no copy of it
    if (data.subtype === 'chat-message') return;

    // a reveal request / accept keeps no row here (none was ever read); the basis shells answer it
    if (data.subtype === 'reveal-request' || data.subtype === 'reveal-accept') return;

    if (data.subtype === 'broadcast-post') {
      // Phase 27.4 — receiver-side filter for direct-fan-out posts
      // (sent via the contact graph rather than the group pubsub).
      // Drop muted senders; drop posts beyond my maxDistanceKm if I
      // know my own location.  Otherwise, mirror as a regular item
      // so the board renders it.
      if (muted && (
        (data.fromStableId && muted.has(data.fromStableId)) ||
        (data.fromWebid    && muted.has(data.fromWebid))
      )) return;


      // Distance filter: receiver checks against own location.
      if (typeof data.maxDistanceKm === 'number' && members) {
        try {
          const me = await members.resolveByWebid(localActor);
          const sender = await members.resolveByWebid(data.fromWebid);
          const myCell     = me?.location?.cell;
          const senderCell = sender?.location?.cell;
          if (myCell && senderCell) {
            const d = _distanceKm(myCell, senderCell);
            if (d > data.maxDistanceKm) return;
          }
        } catch { /* tolerate failure — better to deliver than to drop */ }
      }

      // Mirror the post into the local item store as a regular
      // typed item with `source.broadcast: true` so the board
      // surfaces it.  Dedupe on data.postId.
      const open = await itemStore.listOpen({});
      if (open.some((i) => i?.source?.requestId === data.postId)) return;

      // Phase 27.7 — decide whether this post is "notify-worthy":
      //   - sender is in my ContactBook at any trust level, OR
      //   - the post meets what I offer (the host's `matchesMine`: my drivers of kind 'offering', on this device).
      // Loose-contact posts that don't match stay silent (mirror
      // only; no banner / notification).
      let isContact = false;
      let matchesSkills = false;
      // the post's type as the sender stored it (`postType`; `type` is the message's own)
      const postType = data.postType ?? data.kind ?? 'request';
      try {
        // the contact book when the host gives one (a book row IS a contact); else the member map's relation
        isContact = typeof contacts?.get === 'function'
          ? !!(await contacts.get(data.fromWebid))
          : (await members?.resolveByWebid(data.fromWebid))?.relation === 'contact';
      } catch {}
      try {
        // its type and kind as the sender sent them: a post that states no side meets nothing (the driver matcher)
        const post = {
          type:       postType,
          kind:       data.kind ?? null,
          text:       typeof data.text === 'string' ? data.text : '',
          categoryId: data.categoryId ?? null,
          skillTags:  Array.isArray(data.skillTags) ? data.skillTags : [],
          requiredSkills: Array.isArray(data.requiredSkills) ? data.requiredSkills : [],
        };
        // a contact-fanout post is in no circle (its envelope names none): it is judged by the default self
        matchesSkills = typeof matchesMine === 'function' && (await matchesMine(null, post)) === true;
      } catch {}
      const notifyWorthy = isContact || matchesSkills;

      await itemStore.addItems([{
        type:       postType,
        ...(data.kind ? { kind: data.kind } : {}),
        text:       data.text ?? '(broadcast)',
        requiredSkills: data.requiredSkills ?? [],
        visibility: 'household',
        source: {
          requestId:    data.postId,
          broadcast:    true,
          via:          'contact-fanout',
          from:         data.fromWebid,
          fromPubKey,
          fromStableId: data.fromStableId ?? null,
          targets:      Array.isArray(data.targets) ? data.targets : [],
          maxDistanceKm: data.maxDistanceKm ?? null,
          categoryId:   data.categoryId ?? null,
          skillTags:    Array.isArray(data.skillTags) ? data.skillTags : [],
          viaAutoMatch: !isContact,    // sender wasn't in my contacts → loose-contact path
          notifyWorthy,
          // Phase 39 — attachment metadata (no `ref` until fetched).
          attachments:  Array.isArray(data.attachments) ? data.attachments : [],
        },
        ...(typeof data.dueAt === 'number' ? { dueAt: data.dueAt } : {}),
      }], { actor: data.fromWebid ?? `pubkey:${fromPubKey?.slice?.(0, 12) ?? '?'}` });
      agent.emit('pinboard:contact-broadcast', {
        postId: data.postId, fromWebid: data.fromWebid, notifyWorthy,
      });
      metrics?.record?.(notifyWorthy
        ? 'contact-broadcast-received-notify'
        : 'contact-broadcast-received-silent');
      return;
    }
  }

  agent.on('message', handleIncoming);

  /**
   * Send a chat-message (or reveal event) to a peer.  Looks up the
   * peer's pubKey via MemberMap when only stableId / webid are
   * supplied.  Stores the local copy on success.
   *
   * @param {object} args
   * @param {string} [args.toStableId]  preferred
   * @param {string} [args.toWebid]     back-compat
   * @param {string} [args.toPubKey]    bypass-the-resolver path (test fixtures)
   * @param {string} args.threadId
   * @param {string} args.body          required for subtype='chat-message'
   * @param {'chat-message' | 'reveal-request' | 'reveal-accept' | 'broadcast-post'} [args.subtype='chat-message']
   * @returns {Promise<{ok: boolean, reason?: string, itemId?: string}>}
   */
  async function send(args) {
    const subtype = args.subtype ?? 'chat-message';
    let toPubKey = args.toPubKey ?? null;
    let toWebid  = args.toWebid  ?? null;

    if (!toPubKey && members) {
      let m = null;
      if (args.toStableId) m = await members.resolveByStableId(args.toStableId);
      if (!m && toWebid)   m = await members.resolveByWebid(toWebid);
      if (m) {
        toPubKey = m.pubKey ?? null;
        toWebid  = toWebid  ?? m.webid;
      }
    }
    if (!toPubKey) return { ok: false, reason: 'recipient-pubkey-unknown' };
    if (subtype === 'chat-message' && (typeof args.body !== 'string' || !args.body)) {
      return { ok: false, reason: 'body-required' };
    }
    // A broadcast post doesn't ride on a thread; reveal/chat do.
    const NO_THREAD = new Set(['broadcast-post']);
    if (!NO_THREAD.has(subtype)
        && (typeof args.threadId !== 'string' || !args.threadId)) {
      return { ok: false, reason: 'threadId-required' };
    }

    // Canonical outbound Envelope for the shared core. `id` is the dedup nonce, `ts` the send time; both are echoed
    // byte-identically onto the wire (via `buildChatWire`).
    const envelope = {
      id:     freshNonce(),
      kind:   subtype,
      ts:     Date.now(),
      // the self it is sent AS (`args.sendAs`, a persona in its own circle) — never the general self's id inside a persona's turn
      author: args.sendAs ?? localActor,
      body:   args.body ?? null,
      extras: {
        threadId:     args.threadId ?? null,
        // the device's stable id is the GENERAL self's; a turn sent as another self carries none
        fromStableId: args.sendAs ? null : (localStableId ?? null),
        toWebid,                 // persist-only routing fields
        toPubKey,
        // Phase 39 — `attachment` carries inline-bytes chat-image;
        // `attachments` carries metadata-only on a broadcast-post fanout.
        wireExtras: (args.extras && typeof args.extras === 'object') ? args.extras : null,
      },
    };

    // The shared core sends to the one peer (per-peer transport) and dedups; it keeps no copy of the turn.
    let localId = null;
    try {
      // `circleId`: a turn INSIDE a circle (an answer to a circle post) is that circle's traffic, never the person path
      const sendOpts = { ...(args.sendAs ? { sendAs: args.sendAs } : {}), ...(args.circleId ? { circleId: args.circleId } : {}) };
      const { itemId } = await deliverCore.deliver(envelope, { to: toPubKey, ...(Object.keys(sendOpts).length ? { sendOpts } : {}) });
      localId = itemId ?? null;
    } catch (err) {
      // A tagged transport failure reproduces the legacy soft return; anything
      // else (e.g. a persist failure) propagates, exactly as before the fold.
      if (err && err.__wireChatTransport) return { ok: false, reason: err.message };
      throw err;
    }

    metrics?.record?.(subtype === 'chat-message' ? 'chat-sent' : `${subtype}-sent`);
    return { ok: true, itemId: localId };
  }

  function detach() {
    agent.off?.('message', handleIncoming);
  }

  return { send, detach };
}

// ── Private helpers ─────────────────────────────────────────────────────────
//
// Pre-lift, the distance filter above did
//   `const { distanceKm } = await import('../lib/geo.js');`
// which worked when wireChat lived at `apps/pinboard/src/chat/wireChat.js`.
// After the substrate lift the `'../lib/geo.js'` path resolves to a
// non-existent file inside `packages/chat-p2p/`, breaking RN bundling
// (Metro statically follows dynamic `import()` chains).
//
// Inlined here as a private helper so chat-p2p stays self-contained.
// Canonical implementation lives in `apps/pinboard/src/lib/geo.js` —
// keep the two in sync (or lift this trio into a tiny `@onderling/cell-grid`
// substrate when a third consumer surfaces; rule-of-two not yet
// triggered, the third caller is mobile's own `lib/geo.js`).

const EARTH_R_KM = 6371;

function _cellCenter(cell) {
  if (typeof cell !== 'string') return null;
  const parts = cell.split(':');
  if (parts.length !== 3) return null;
  const [gridM, row, col] = parts.map(Number);
  if (!Number.isFinite(gridM) || !Number.isFinite(row) || !Number.isFinite(col)) return null;
  const lat = (row * gridM) / 111_000;
  const cosLat = Math.cos(lat * Math.PI / 180);
  const lng = cosLat === 0 ? 0 : (col * gridM) / (111_000 * cosLat);
  return { lat, lng };
}

function _distanceKm(cellA, cellB) {
  if (cellA === cellB) return 0;
  const a = _cellCenter(cellA);
  const b = _cellCenter(cellB);
  if (!a || !b) return Infinity;
  const φ1 = a.lat * Math.PI / 180;
  const φ2 = b.lat * Math.PI / 180;
  const Δφ = (b.lat - a.lat) * Math.PI / 180;
  const Δλ = (b.lng - a.lng) * Math.PI / 180;
  const h = Math.sin(Δφ / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  return Math.round(EARTH_R_KM * c * 10) / 10;
}
