/**
 * THE INBOUND WIRING — one composition of what a device does with a peer message, for every shell.
 *
 * Every shell answers the same inbound subtypes with the same shared handlers: the signed lanes and their catch-ups
 * (`buildCircleLanes`), the live governance statement, the contact channel, the join handshake, a member's proven
 * circle address, the delivery receipt, the calendar, a shared file, a reply to a noticeboard post, a sealed copy.
 * Until this module each shell wrote that map out by hand (the phone inside a SCREEN), so a handler added on one
 * shell was missing on the next until somebody noticed. Here the map is built once; a shell hands in only what it
 * alone can answer: where a landed turn is painted, what a calendar invite says on screen, how it asks the catch-up's
 * consent question, what it logs.
 *
 * An entry is present only when what it needs is: no contact channel → no contact subtypes; no shared-with-me store →
 * no `shared-copy`; no pending-redeems map → no `group-redeem-response`. Absent is honest: the router's default
 * handler (or none) takes the subtype, exactly as a shell that never registered it did.
 *
 * What stays with the shell: the router's DEFAULT handler (the phone's main-thread bubble), its own doors (the box's
 * screen and companion offers, a linked person's revoke), and the catch-up kicks on connect.
 */
import { buildCircleLanes } from './circleLanes.js';
import { blockedFirst, blockedAll } from './directDoors.js';
import { perSelf } from './inboundSelf.js';
import { processRefusalLog } from './refusalLog.js';
import { makeCircleGovernancePeerHandler } from './circleLogReceiver.js';
import { makeCircleRecipePeerHandler } from './circleRecipeReceiver.js';
import { circleMediaDoors } from './circleMediaFan.js';
import { makeCircleAddressAnnouncePeerHandler, propagateCircleAddressesAfterJoin } from './circleAddressAnnounce.js';
import { makeHandleGroupRedeemRequest, makeHandleGroupRedeemResponse } from '../core/handlers/groupRedeem.js';
import { makeHandleCalendarInvite } from '../core/handlers/calendarInvite.js';
import { makeHandleCalendarRsvp } from '../core/handlers/calendarRsvp.js';
import { makeHandleCalendarCancel } from '../core/handlers/calendarCancel.js';
import { makeHandleFileShare } from '../core/handlers/fileShare.js';
import { makeHandleThreadedChat } from '../core/handlers/threadedChat.js';
import { makeHandleSharedCopy } from '../core/handlers/sharedCopyReceive.js';
import { makeHandleCirclePost } from '../core/handlers/circlePost.js';
import { landedNoticeboardHandler } from './noticeboardCarry.js';

/**
 * A direct entry's sender check refused a message (someone not known, an answer or a cancel from someone the event does
 * not name, a circle's broadcast from someone not on its roster): one record in the device's refusal log, by subtype.
 * @param {string} lane  the wire subtype
 * @returns {(code: string) => void}
 */
export const inboundRefusal = (lane) => (code) => processRefusalLog().note({ tag: 'door', lane, check: 'sender', reason: code });

/**
 * @param {object} o
 * @param {object} o.agent                 the real agent (sendPeerMessage, identityOfAddress, circleAddressFor, …)
 * @param {Function} o.callSkill           the shell's callSkill
 * @param {Function} [o.publishEvent]      the shell's event sink (the log, or the box's walk log)
 * @param {object} o.lanes                 `buildCircleLanes`'s options WITHOUT `agent` / `sendToPeer` (added here)
 * @param {object} [o.eventLog]            the device log the governance broadcast lands on
 * @param {object|null} [o.govRail]        the governance rail; null → no live governance broadcast entry
 * @param {Function} [o.onGovChange]       the shell's reaction to a landed governance statement
 * @param {object|null} [o.contactChannel] the contact channel; null → no contact subtypes
 * @param {Function} [o.onContactReply]    a turn that lands in a contact thread (the `in` subtype)
 * @param {Function} [o.onContactMessage]  a person's message (the `out` subtype); defaults to `onContactReply`
 * @param {Map|null} [o.pendingRedeems]    the joiner's pending join requests; null → no response entry
 * @param {Function} [o.onAdmitted]        an admission landed (the pair roster's co-admin rule, the launcher's re-read)
 * @param {Function} [o.grantSealedAudience] a proven device address joins a sealed circle's readers
 * @param {Function} [o.applyIncomingReceipt] the delivery-receipt reducer; null → no `delivery-receipt` entry
 * @param {object|null} [o.nearbyRoom]     the Nearby room binding (its handlers, its receipt hook)
 * @param {{pendingStore: object, dedup?: Set}|null} [o.recipe]  the circle recipe stash; null → no entry
 * @param {{blobs: {get: Function, put: Function}}|null} [o.circleMedia]  this device's blob store: a circle file's sealed
 *   bytes a member fanned are kept there, and a member who asks for one held here is answered (circleMediaFan.js
 *   `circleMediaDoors`); null → neither the `circle-media-bytes` nor the `circle-media-request` entry. `keepsOverCap`
 *   (the box alone): a file over the fan's cap a member sends it is kept too, so the box can give it while the poster is away
 * @param {{addMainBubble: Function}|null} [o.calendar]  the calendar's on-screen heads-up; null → no calendar entries
 * @param {Function|null} [o.deliverToContactThread] where a peer's file or post reply lands; null → neither entry
 * @param {boolean} [o.peerFiles]        false → no `file-share` entry beside the post reply (the box keeps no peer's file)
 * @param {(lane: string) => (code: string) => void} [o.refusedAt]  where a refused message is noted (default: the device's
 *   refusal log); the box also says it in its walk log
 * @param {Function} [o.notePeer]          a first file or reply makes the sender a contact row
 * @param {object|null} [o.sharedWithMeStore] the shared-with-me store; null → no `shared-copy`
 * @param {(circleId: string, post: object) => Promise<object>} [o.openPost]  opens a sealed post for the match (`boardPostOpener`)
 * @param {boolean} [o.noticeboardLanded]  a noticeboard post another member made, landed through the items lane, resonates
 *   here (the circle-post handler, for the self this device is in that circle)
 * @param {(circleId: string) => any} [o.addressesLearned]  a member's address was recorded here (the fallback offer looks again)
 * @param {Function} [o.t]  the shell's translator: what this wiring stores worded (a match's notification) is in the person's language
 * @param {Function} [o.ownModel]  the person's own model and its route (`ownMatchModel`): the match judge (`matchJudge.js`)
 * @param {Function} [o.circlePolicyOf]  a circle's policy as this device holds it: a circle set to "no model" is never judged
 * @param {object} [o.logger]
 * @returns {{handlers: object, lanes: object}}  the router's handler map, and the lane table (its catch-ups, carriers)
 */
export function buildInboundWiring({
  agent, callSkill, publishEvent = () => {},
  lanes: laneOpts = {}, eventLog = null, govRail = null, onGovChange = () => {},
  contactChannel = null, onContactReply = null, onContactMessage = null,
  pendingRedeems = null, onAdmitted = null, grantSealedAudience = null,
  applyIncomingReceipt = null, nearbyRoom = null,
  recipe = null, calendar = null, circleMedia = null,
  deliverToContactThread = null, notePeer = () => {},
  sharedWithMeStore = null, noticeboardLanded = false, openPost = null, addressesLearned = null, peerFiles = true, refusedAt = inboundRefusal,
  t, getMatchDeclines = null, ownModel = null, circlePolicyOf = null, logger = console,
} = {}) {
  if (noticeboardLanded) {
    agent?.setNoticeboardLandedHook?.(landedNoticeboardHandler({
      // …resonating with the drivers of the self this device is in that circle (a persona's circle is the persona's)
      handleCirclePost: makeHandleCirclePost({ callSkill, publishEvent, t, getMatchDeclines, openPost, ownModel, circlePolicyOf, profileIdOf: (cid) => agent.profileIdOf?.(cid) ?? 'default' }),
      self: agent.identity?.pubKey ?? null,
    }));
  }
  const sendPeer = (addr, payload, opts) => agent.sendPeerMessage(addr, payload, opts);
  // an entry built per self: the device's waist made as the self the message is for (the inbound door's `self`)
  const selfDoor = (subtype) => ({ callSkill, selfOf: agent?.selfOfAddress ? (to) => agent.selfOfAddress(to) : null, onRefused: refusedAt(subtype) });
  // the PERSON behind an address (a code bound to one person, a thread keyed on the person, not the route it came by)
  const personOf = (addr) => agent?.identityOfAddress?.(addr) ?? addr;
  // …as a contact of the persona a turn came to (`to`, an address of mine): the thread it lands in
  const contactAt = async (id, to) => (await agent?.messageRequests?.contactIdAt?.(id, to)) ?? id;
  const lanes = buildCircleLanes({ ...laneOpts, agent, sendToPeer: sendPeer });
  // the contact door's known, for an entry that keeps nothing from anyone else; no channel = nobody is known. Asked
  // about the PERSON behind the address (someone I wrote to first is known by the thread's person id), as the file door is
  const knownOnly = (_contactId, fromAddr, to) => (contactChannel?.knownSender ? contactChannel.knownSender(personOf(fromAddr), fromAddr, to) : false);
  const handlers = {
    // the signed lanes and the personal ones, from the one lane table
    ...lanes.handlers,
    // the Nearby room's inbound side — asks, answers, cards, room chat, broadcast invites
    // the Nearby room: people in the same room, direct contact (not a circle): a block refuses them
    ...blockedAll((a) => agent?.messageRequests?.isBlocked?.(a), nearbyRoom?.handlers ?? {}),
    // a live governance statement, verified at this device's rail (the catch-up alone would leave a device behind until
    // its next reconnect); a landed decision reaches my other devices through the lane table's carrier
    ...(govRail ? {
      'circle-governance-broadcast': makeCircleGovernancePeerHandler({
        eventLog, rail: govRail, onChange: onGovChange, onLanded: lanes.landedCarrier?.governance,
      }),
    } : {}),
    // a contact's turn and a person's message, through the shared channel
    ...(contactChannel && typeof onContactReply === 'function' ? {
      [contactChannel.subtypes.in]:  blockedFirst((a) => agent?.messageRequests?.isBlocked?.(a), contactChannel.replyHandler(onContactReply)),
      [contactChannel.subtypes.out]: blockedFirst((a) => agent?.messageRequests?.isBlocked?.(a), contactChannel.messageHandler(onContactMessage ?? onContactReply)),
    } : {}),
    // the join handshake: the admin verifies a redeem, admits, returns its own proven per-circle address and hands the
    // circle the newcomer's (nobody else can: a fresh joiner cannot address the other members yet)
    'group-redeem-request': blockedFirst((a) => agent?.messageRequests?.isBlocked?.(a), makeHandleGroupRedeemRequest({
      callSkill, sendPeer, publishEvent, identityOf: personOf,
      ...(typeof onAdmitted === 'function' ? { onAdmitted } : {}),
      circleAddressFor: (gid) => agent?.circleAddressFor?.(gid) ?? null,
      sendAsFor: (gid) => agent?.circleSelf?.(gid)?.sendAs ?? null,
      signCircleAddress: (gid, addr) => agent?.signCircleLink?.(gid, gid, addr) ?? null,
      propagateCircleAddresses: ({ circleId, newMemberWebid }) => propagateCircleAddressesAfterJoin({ agent, circleId, newMemberWebid }),
      // the one answer to a proven request may leave on the person key (the send gate's invite exchange)
      inviteExchange: agent?.inviteExchange ?? null,
      membershipStatementsOf: (gid) => agent?.membershipRail?.storedStatements?.(gid) ?? [],   // a repeat's answer: the join signed before
      logger,
    })),
    ...(pendingRedeems ? { 'group-redeem-response': blockedFirst((a) => agent?.messageRequests?.isBlocked?.(a), makeHandleGroupRedeemResponse({ pendingMap: pendingRedeems })) } : {}),
    // a member's proven per-circle address (every announcement carries its own proof, so the sender is not trusted)
    'circle-address-announce': makeCircleAddressAnnouncePeerHandler({
      agent, logger, onRefused: refusedAt('circle-address-announce'), ...(typeof grantSealedAudience === 'function' ? { grantSealedAudience } : {}),
      onRecorded: addressesLearned,
    }),
    // delivery honesty — the peer's app stored our message (the room confirms with the same receipt)
    ...(typeof applyIncomingReceipt === 'function' ? {
      'delivery-receipt': blockedFirst((a) => agent?.messageRequests?.isBlocked?.(a), (from, payload) => { nearbyRoom?.onReceipt?.(from, payload); applyIncomingReceipt(payload, from); }),
    } : {}),
    ...(recipe?.pendingStore ? {
      'circle-recipe-broadcast': makeCircleRecipePeerHandler({ pendingStore: recipe.pendingStore, dedup: recipe.dedup ?? new Set(), logger,
        isMember: (cid, addr) => agent?.isMemberOf?.(cid, addr) ?? false, onRefused: refusedAt('circle-recipe-broadcast') }),
    } : {}),
    // a circle file's sealed bytes, fanned once by the member who posted it, and a member's ask for one this device holds
    ...(circleMedia?.blobs ? (() => {
      const doors = circleMediaDoors({ blobs: circleMedia.blobs, keepsOverCap: circleMedia.keepsOverCap === true, agent, callSkill, refusedAt });
      return { 'circle-media-bytes': doors.bytes, 'circle-media-request': doors.request };
    })() : {}),
    ...(calendar ? {
      // built per self (inboundSelf.js): an appointment written to a persona's address is that persona's, and an answer or
      // a cancel is read on that persona's calendar, never on the general one's
      'calendar-invite': blockedFirst((a) => agent?.messageRequests?.isBlocked?.(a), perSelf(selfDoor('calendar-invite'), (_self, callAs) => makeHandleCalendarInvite({ callSkill: callAs, publishEvent, addMainBubble: calendar.addMainBubble ?? (() => {}),
        isKnownSender: knownOnly, onRefused: refusedAt('calendar-invite') }))),
      'calendar-rsvp':   blockedFirst((a) => agent?.messageRequests?.isBlocked?.(a), perSelf(selfDoor('calendar-rsvp'), (_self, callAs) => makeHandleCalendarRsvp({ callSkill: callAs, publishEvent, onRefused: refusedAt('calendar-rsvp') }))),
      'calendar-cancel': blockedFirst((a) => agent?.messageRequests?.isBlocked?.(a), perSelf(selfDoor('calendar-cancel'), (_self, callAs) => makeHandleCalendarCancel({ callSkill: callAs, publishEvent, onRefused: refusedAt('calendar-cancel') }))),
    } : {}),
    // a peer's file, and a reply to one of OUR noticeboard posts, land in THAT SENDER's contact thread
    ...(typeof deliverToContactThread === 'function' ? {
      ...(peerFiles ? { 'file-share': blockedFirst((a) => agent?.messageRequests?.isBlocked?.(a), makeHandleFileShare({
        deliverToThread: async ({ contactId, fromAddr, to, file, messageId, ts, sealed }) =>
          deliverToContactThread({ contactId: await contactAt(contactId, to), fromAddr, text: '', file, messageId, ts, ...(sealed ? { sealed } : {}) }),
        identityOf: personOf,
        // a file sealed to the person opens with my key for the version it names (the text turn's seal)
        openFor: (sealed, fromAddr) => agent?.contactSeal?.openFor?.(sealed, fromAddr) ?? null,
        // a file from someone the person did not choose is refused (the channel's door decides who is known)
        isKnownSender: (contactId, fromAddr, to) => (contactChannel?.knownSender ? contactChannel.knownSender(contactId, fromAddr, to) : true),
        notePeer,
        publishEvent,
      })) } : {}),
      'chat-message': blockedFirst((a) => agent?.messageRequests?.isBlocked?.(a), makeHandleThreadedChat({
        deliverToThread: async ({ contactId, fromAddr, to, text, messageId, ts, replyTo }) =>
          deliverToContactThread({ contactId: await contactAt(contactId, to), fromAddr, text, messageId, ts, replyTo }),
        notePeer,
        identityOf: personOf,
        noteAnswer: (addr, requestId) => agent?.noteAnswer?.(addr, requestId),
        isKnownSender: (contactId, fromAddr, to) => (contactChannel?.knownSender ? contactChannel.knownSender(contactId, fromAddr, to) : true),
      })),
    } : {}),
    // a sealed copy pushed straight to us lands in the per-person "shared with me" store
    ...(sharedWithMeStore ? { 'shared-copy': blockedFirst((a) => agent?.messageRequests?.isBlocked?.(a), makeHandleSharedCopy({ store: sharedWithMeStore, publishEvent,
      isKnownSender: knownOnly, onRefused: refusedAt('shared-copy') })) } : {}),
  };
  return { handlers, lanes };
}
