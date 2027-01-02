/**
 * THE ROUTED RECEIVE: what every transport hands an inbound envelope to before the shell's router sees it.
 *
 * In order: the ask-back filter (restoredCircleAskBack.js) with the sign it gives of which address a member admits
 * (speakAsHeard.js `read`), the mutual-pairing request, the cut old item envelope, a peer's not-understood answer, a
 * frame naming a circle this restored device is still held in (heldCircleHeard.js), the shell's router, and the
 * not-understood answer back for a named subtype that router did not take. The router is reached through the inbound
 * door, which hands each message on with the self that owns the address it came to (src/v2/inboundSelf.js).
 *
 * ONE composition. The agent's connectPeerTransport builds its receive from it, and a test harness on an in-process bus
 * (which reaches the secure agent without connectPeerTransport) goes through it by `agent.receiveThrough`: before that,
 * the bus skipped every step above and bus walks were green where the relay showed the bug
 * (test/fitness/busReceiveIsTheShellReceive.test.js).
 *
 * The secure-mesh receive path delivers a SINGLE `{ from, payload, ts }` env (createSecureAgent makeReceiveHandler →
 * onPeerMessageFn({from,payload,ts})), and the shell router (makePeerRouter) takes that env object too.
 */
import { isAskBack } from '../../v2/restoredCircleAskBack.js';
import { isNotUnderstood } from '../../v2/notUnderstood.js';
import { log as structuredLog } from '@onderling/logger';
import { makeInboundSelfDispatch } from '../../v2/inboundSelf.js';

/**
 * @param {object} d the agent's own parts, read at receive time
 * @returns {(shellRouter: Function) => (env: object) => unknown} the receive around one shell router; building it also
 *   sets the shell door (`shellDoorRef`) that `takePeerMessage` hands a message that came inside another
 */
export function createRoutedReceive({
  shellDoorRef, speakAsHeard, restoredAskBack, circleAddressFor, maySpeakIn, onParked, refused, selfPubKey,
  pairRequestAllowed, addCirclePeer, notUnderstood, ourWire, heldCircleAsk, peerSend, selfOf = null,
}) {
  return (shellRouter) => {
    // THE ONE INBOUND DOOR (the persona wall): which of this device's selves a message is for is asked once, from the
    // address it came to (`selfOf`, the agent's `selfOfAddress`), and the router gets it with that self (inboundSelf.js).
    // Every path below that reaches the router (the router, an asked-back delivery, a message inside another) is this one.
    const toShell = (typeof shellRouter === 'function' && typeof selfOf === 'function')
      ? makeInboundSelfDispatch({ selfOf, handOn: (env) => shellRouter(env) }) : shellRouter;
    shellDoorRef.current = (env) => toShell?.(env);
    return (env) => {
      // a member's ask-back came TO an address of mine it does not admit yet: no sign of which it admits (speakAsHeard.js `read`)
      speakAsHeard.read(env, isAskBack);
      const askedBack = restoredAskBack.receive(env, { ownAddressOf: circleAddressFor, isMember: maySpeakIn, deliver: (e) => toShell?.(e), onHeld: (c) => onParked(c, { reason: 'asked-back' }), onDropped: () => refused('asked-back-not-the-answer') });
      if (askedBack !== null) return askedBack;
      // mutual pairing — the other device added us as a peer and asks us to add it back, so the
      // sync is bidirectional from one scan. Add + persist (no echo → no loop), then consume.
      const pr = env?.payload?.__pairReq;
      if (pr && typeof pr.addr === 'string' && pr.addr && pr.addr !== selfPubKey()) {
        const cid = (typeof pr.circleId === 'string' && pr.circleId) ? pr.circleId : null;
        if (!cid) { refused('pair-request-no-circle'); return undefined; }   // names no circle: nothing added
        // Honoured only from a member of that circle (by the roster the membership rail folds) or one of my own
        // devices — the sender AND the address it asks to add. A stranger's request would otherwise grow the
        // circle's persisted peer list on its say-so, and make this device re-fan every open item to every member
        // as often as it liked. Refused: counted, nothing added, nothing sent.
        pairRequestAllowed(cid, [pr.addr, env?.from])
          .then((ok) => {
            if (!ok) { refused('pair-request-stranger'); return null; }
            return addCirclePeer(cid, pr.addr);
          })
          .catch(() => {});
        return undefined;   // taken: the request is answered (or counted) by the chain above
      }
      // THE OLD ITEM-ENVELOPE WIRE IS CUT INBOUND (2026-10-07). An envelope tagged `__ntfyEnv` used to reach
      // notify-envelope, which writes its payload into this agent's local pseudo-pod at whatever `ref` it names
      // before anything checks it — the pod that holds this agent's endorsements (the catalogue's trust). Any
      // address that could say hello on the relay could rewrite them. Nothing current sends the shape (items ride
      // the signed items lane), so it stops here, counted, and writes nothing. The adapter and the mirror stay in
      // the tree (kept mechanisms); the wire to them is what is cut.
      if (env?.payload && typeof env.payload === 'object' && Object.prototype.hasOwnProperty.call(env.payload, '__ntfyEnv')) {
        refused('old-envelope');
        return { refused: true };
      }
      // A PEER'S ANSWER that it could not receive a subtype of ours (notUnderstood.js): kept per peer (the words on its
      // row), logged once, never answered and never handed to the shell router (so it can never be "unknown" itself).
      if (isNotUnderstood(env?.payload)) {
        const kind = notUnderstood.noteAnswer(env?.from, env.payload, ourWire());
        // an older build: kept for its row; the SAME wire: two current builds disagree, a gap in one of our shells
        if (kind) {
          try { structuredLog.warn('agent', kind === 'older' ? 'peer.not-understood' : 'peer.not-understood.same-wire', { of: env.payload.of, wire: env.payload.wire ?? null, peer: String(env?.from ?? '?').slice(0, 12) }); } catch { /* the log never breaks */ }
        }
        return undefined;
      }
      // a frame naming a circle this restored device is still held in: that circle's history is asked again
      // (heldCircleHeard.js; once per quiet window, to the members and own devices, never to the sender)
      {
        const named = env?.payload?.circleId ?? env?.payload?.groupId ?? null;
        if (typeof named === 'string' && named) heldCircleAsk.heard(named, env?.from ?? null).catch(() => {});
      }
      const verdict = toShell?.(env);
      // …and a NAMED subtype the shell router did not take: answered ONCE per peer and subtype per start, through the
      // send gate (a blocked peer gets nothing; the answer is direct contact). Only a verified sender reaches here.
      Promise.resolve(verdict).then((v) => {
        const answer = notUnderstood.answerFor(env?.from, v?.notUnderstood, ourWire());
        if (answer) return peerSend(env.from, answer);
        return null;
      }).catch(() => {});
      return verdict;
    };
  };
}
