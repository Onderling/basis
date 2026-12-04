/**
 * Inbound `shared-copy` handler — the RECEIVE side of the SILENT out-of-circle delivery (Frits' call).
 *
 * A peer who SILENTLY shares an item out of their circle pushes the sealed COPY over the relay directly to this
 * device's peer as a `{ subtype:'shared-copy', sealed, itemMeta, from }` envelope (circleShare.js
 * `shareSilentCopyToPublishedKey` → the injected `sendSharedCopy`). The peer router (peerRouter.js) dispatches
 * on `payload.subtype`, so registering this handler under `'shared-copy'` in the router's `handlers` map lands
 * every received copy into the per-user "shared with me" store (sharedWithMeStore.js). The recipient later opens
 * each copy with the sealing key derived from their OWN network identity (see sharedWithMe.js `openSharedCopy`).
 *
 * Mirrors makeHandleFileShare: pure, portable (no DOM/RN), best-effort — a malformed envelope is dropped with a
 * warning, never thrown (the router already swallows rejections, but we guard the store IO ourselves too).
 *
 * @param {object}   args
 * @param {{add:(entry:object)=>Promise<*>}} args.store     the sharedWithMeStore (its `.add` appends + dedupes)
 * @param {(event:object)=>void}             [args.publishEvent]  optional log/notification sink
 * @param {(rows:Array)=>void}               [args.onReceived]    optional re-render hook (fed the new list)
 * @param {(contactId:string, fromAddr:string, to:string|null)=>Promise<boolean>|boolean} [args.isKnownSender]  the contact
 *   door's known (a copy from anyone else is not kept)
 * @param {(code:string)=>void}              [args.onRefused]     the refusal log
 * @param {{info?,warn?,error?}}             [args.logger]
 * @returns {(fromAddr:string, payload:object, ctx?:object) => Promise<void>}
 */
export function makeHandleSharedCopy({
  store, publishEvent, onReceived, isKnownSender = null, onRefused = null, logger = console,
} = {}) {
  if (!store || typeof store.add !== 'function') {
    throw new Error('makeHandleSharedCopy: a shared-with-me store with .add() is required');
  }

  return async function handleSharedCopy(fromAddr, payload, ctx = null) {
    const sealed = payload?.sealed;
    if (!sealed || typeof sealed !== 'object') {
      logger.warn?.('[peer] shared-copy missing sealed payload', payload);
      return;
    }
    // FROM SOMEONE THE PERSON DID NOT CHOOSE: not kept (the decision of 2026-11-12: someone not chosen may not write
    // first). `isKnownSender` is the contact channel's `knownSender`; absent, nothing is kept (fail closed).
    let known = false;
    try { known = typeof isKnownSender === 'function' && (await isKnownSender(fromAddr, fromAddr, ctx?.to ?? null)) === true; } catch { known = false; }
    if (!known) { try { onRefused?.('sender-not-known'); } catch { /* the log never breaks a receive */ } return; }
    const itemMeta = (payload?.itemMeta && typeof payload.itemMeta === 'object') ? payload.itemMeta : {};
    const entry = {
      sealed,
      itemMeta,
      from:       fromAddr,   // the wire's sender, never a name the payload chooses
      receivedAt: Date.now(),
    };
    await Promise.resolve(store.add(entry))
      .then((rows) => {
        try { onReceived?.(rows); } catch { /* re-render is best-effort */ }
        publishEvent?.({
          app:     'circle',
          type:    'notification',
          actor:   entry.from,
          payload: { message: `📥 shared with you: ${itemMeta.sourceType ?? 'item'}` },
        });
      })
      .catch((err) => logger.error?.('[peer] shared-copy store failed', err));
  };
}
