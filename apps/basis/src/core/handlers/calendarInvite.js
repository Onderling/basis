/**
 * Inbound calendar-invite handler. Bundle H Phase 2 — lifted
 * from `apps/basis/web/main.js:477`.
 *
 * On a peer's `calendar-invite` envelope: persists the event locally
 * via `calendar.addEvent` (with `_organiserAddr` so the RSVP knows
 * where to send), then renders a time-card embed in the chat shell's
 * "main" thread.  Publishes a notification event so /logs + matching
 * threads also surface the invite.
 *
 * Deps:
 *   - `callSkill('calendar', 'addEvent', …)` — the substrate write
 *   - `addMainBubble(bubble)` — adds a shell-message to the host's
 *     main/landing thread; caller pre-binds the thread (web:
 *     store.getThread('main').addShellMessage; mobile: lambda that
 *     calls appendBubble(MAIN_THREAD_ID, bubble))
 *   - `publishEvent(event)` — fan into the event router (notifications)
 *
 * @param {object} args
 * @param {(appOrigin: string, opId: string, args: object) => Promise<*>} args.callSkill
 * @param {(bubble: object) => void}                                       args.addMainBubble
 * @param {(event: object) => void}                                        [args.publishEvent]
 * @param {(contactId: string, fromAddr: string, to: string|null) => Promise<boolean>|boolean} [args.isKnownSender]  the
 *   contact door's known (an invite from anyone else is not kept)
 * @param {(code: string) => void}                                         [args.onRefused]  the refusal log
 * @param {{info?, warn?, error?}}                                         [args.logger]
 * @returns {(fromAddr: string, payload: object) => Promise<void>}
 */
export function makeHandleCalendarInvite({
  callSkill, addMainBubble, publishEvent, isKnownSender = null, onRefused = null, logger = console,
} = {}) {
  if (typeof callSkill     !== 'function') throw new Error('makeHandleCalendarInvite: callSkill required');
  if (typeof addMainBubble !== 'function') throw new Error('makeHandleCalendarInvite: addMainBubble required');

  return async function handleCalendarInvite(fromAddr, payload, ctx = null) {
    const event = payload?.event;
    if (!event?.id || !event?.title || !event?.startsAt) {
      logger.warn?.('[peer] calendar-invite missing fields', { id: !!event?.id, title: !!event?.title, startsAt: !!event?.startsAt });
      return;
    }
    // FROM SOMEONE THE PERSON DID NOT CHOOSE: not kept (the decision of 2026-11-12: someone not chosen may not write
    // first). `isKnownSender` is the contact channel's `knownSender`; absent, nothing is kept (fail closed).
    let known = false;
    try { known = typeof isKnownSender === 'function' && (await isKnownSender(fromAddr, fromAddr, ctx?.to ?? null)) === true; } catch { known = false; }
    if (!known) { try { onRefused?.('sender-not-known'); } catch { /* the log never breaks a receive */ } return; }
    try {
      await callSkill('calendar', 'addEvent', {
        id:            event.id,
        title:         event.title,
        when:          event.startsAt,
        until:         event.endsAt,
        location:      event.location,
        attendees:     event.attendees ?? [],
        organiser:     event.organiser ?? fromAddr,
        _organiserAddr: fromAddr,
      });
    } catch (err) {
      logger.error?.('[peer] failed to ingest invite locally', err);
      return;
    }
    addMainBubble({
      kind:           'embed-card',
      messageId:      `invite-${event.id}`,
      threadId:       null,
      lifecycleState: 'live',
      embed: {
        kind:      'time-card',
        appOrigin: 'calendar',
        itemRef:   { app: 'calendar', type: 'calendar-event', id: event.id },
        snapshot: {
          id:       event.id,
          type:     'calendar-event',
          title:    event.title,
          startAt:  event.startsAt,
          endAt:    event.endsAt,
          ...(event.location ? { location: event.location } : {}),
          state:    'open',
          fields:   {
            state:     'open',
            organiser: event.organiser ?? fromAddr,
            ...(event.attendees?.length ? { attendees: event.attendees.join(', ') } : {}),
          },
        },
        issuedBy: fromAddr,
      },
    });
    publishEvent?.({
      app:     'calendar',
      type:    'notification',
      actor:   fromAddr,
      payload: { message: `📅 calendar invite: ${event.title}` },
    });
  };
}
