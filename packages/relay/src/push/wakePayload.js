/**
 * wakePayload — the CONTENTLESS wake-nudge payload + the two push MODES.
 *
 * The offline-delivery ladder wakes a backgrounded/killed device so it can
 * reconnect and PULL its sealed messages (the pull is capability-gated + sealed;
 * see `apps/companion-node` M2 sealed inbox). The wake itself carries NOTHING
 * about who/what — only "reconnect and pull". Two OS-level shapes exist:
 *
 *   • SILENT  (`content-available:1`, data-only) — iOS's UNRELIABLE path:
 *     "opportunistic, not guaranteed", throttled, dropped in Low Power Mode
 *     (NOTE-ios-app-market-analysis §"The iOS constraint"). This is what the
 *     v0 `ExpoPushSender` sent. Kept as the DEFAULT for full back-compat.
 *
 *   • RELIABLE (`mutable-content:1` + a generic alert) — the path Signal /
 *     Element(Matrix) use: an alert push gets CPU in a Notification Service
 *     Extension (NSE) on ~every delivery, so the app can fetch + decrypt + REWRITE
 *     the notification before it shows. The alert title/body here are GENERIC
 *     PLACEHOLDERS (no sender, no content) that the NSE overwrites once it has
 *     pulled + decrypted the sealed blob. `mutable-content` only fires the NSE
 *     when a user-visible alert is present, so a placeholder alert is REQUIRED —
 *     it is still contentless (it names nobody and nothing).
 *
 * Both modes carry the SAME data, `{ wake: true }`, and nothing else — no sender,
 * circle, message, count, nor even a content-free `hint`: a field saying a
 * MESSAGE is waiting tells the push provider (Google, Apple) a person's
 * communication pattern on every delivery (decision 2026-07-31, "A wake
 * notification carries NOTHING but the fact of a wake"). The device opens its
 * connection and looks either way; any richer local notification copy is
 * derived after waking, from what the device holds.
 *
 * This module is pure + framework-free so the payload SHAPE is unit-testable
 * without a network (the substrate proof); the on-device NSE that consumes
 * `mutable-content` is the native follow-up (see the iOS reliable-wake runbook).
 */

/** The wake data — identical in both modes: the fact of a wake, nothing else. Every wake sender spreads this. */
export const CONTENTLESS_WAKE = Object.freeze({ wake: true });

/**
 * The per-message wire flag that SUPPRESSES the offline push-wake. A message is
 * still hold-forwarded (buffered + replayed on the recipient's next presence),
 * but the OS push wake is NOT fired for it.
 *
 * WHY: routine governance events — individual VOTES, resolves — and reports are
 * noise for an offline device. Only a decision OPENING (a governance `propose`,
 * per basis `governanceWakeHint`) is worth waking someone up for. The sender (the
 * governance/report fan) stamps `envelope.noWake = true` on the wire envelope for
 * the events that must NOT wake; the relay honours it in the enqueue→wake path.
 * Absent/false ⇒ wake as before — fully backward compatible.
 */
export const NO_WAKE_FIELD = 'noWake';

/**
 * Does this wire envelope ask the relay to SKIP the offline push-wake? True only
 * when the sender explicitly stamped `noWake: true`. Any other shape (absent,
 * false, non-object) ⇒ false ⇒ the relay wakes exactly as it always has.
 *
 * @param {object|null|undefined} envelope
 * @returns {boolean}
 */
export function envelopeSuppressesWake(envelope) {
  return !!envelope && typeof envelope === 'object' && envelope[NO_WAKE_FIELD] === true;
}

/**
 * Generic placeholder alert for the RELIABLE (NSE) path. Names nobody and
 * nothing; the NSE rewrites it after it fetches + decrypts the sealed blob.
 * Frozen so a caller can't accidentally leak content in through here.
 */
export const RELIABLE_WAKE_ALERT = Object.freeze({
  title: 'New activity',
  body:  'Open to sync your latest messages',
});

export const WAKE_MODES = Object.freeze({ silent: 'silent', reliable: 'reliable' });

/**
 * Assert a `data` object is exactly the wake (`{ wake: true }`). Throws on any
 * other key — content, sender, or a content-free hint alike — and on a missing
 * or non-true `wake`, so no sender can widen the wake. Returns the data
 * unchanged on success; `null`/`undefined` yields a fresh copy of the wake.
 */
export function assertContentlessWake(data) {
  if (data == null) return { ...CONTENTLESS_WAKE };
  for (const k of Object.keys(data)) {
    if (!Object.hasOwn(CONTENTLESS_WAKE, k)) {
      throw new Error(`wakePayload: a wake carries nothing but the fact of a wake — unexpected key ${JSON.stringify(k)}`);
    }
  }
  if (data.wake !== true) throw new Error('wakePayload: a wake carries nothing but the fact of a wake — `wake` must be true');
  return data;
}

/**
 * Build the Expo push-send BODY for a wake, in the given mode. Pure — no fetch,
 * no side effects — so the SHAPE (alert + mutable-content + contentless data,
 * or silent content-available) is asserted directly in tests.
 *
 * @param {object} args
 * @param {string} args.token             device push token
 * @param {object} [args.data]            the wake data (default CONTENTLESS_WAKE; anything else throws)
 * @param {object} [args.opts]            { priority }
 * @param {'silent'|'reliable'} [args.mode='silent']
 * @returns {object} the Expo `send` body
 */
export function buildExpoWakeBody({ token, data, opts = {}, mode = WAKE_MODES.silent } = {}) {
  const wakeData = assertContentlessWake(data);
  const body = {
    to:       token,
    data:     wakeData,
    priority: opts.priority ?? 'high',
  };

  if (mode === WAKE_MODES.reliable) {
    // RELIABLE — alert-push + mutable-content:1 → the NSE runs and rewrites the
    // (generic, contentless) alert after fetching + decrypting the sealed blob.
    body.mutableContent = true;              // Expo → APNs `mutable-content:1`
    body.title = RELIABLE_WAKE_ALERT.title;  // generic placeholder — NSE overwrites
    body.body  = RELIABLE_WAKE_ALERT.body;
  } else {
    // SILENT — data-only content-available:1 (v0 default; UNRELIABLE on iOS).
    body._contentAvailable = true;
  }
  return body;
}
