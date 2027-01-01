# Contacts and personas

The person's 1:1 contacts, what each contact sees of them, and who may write to them first. Started 2026-11-12 with
message requests; the rest of the area (the book, trust, personas, disclosure, Mij) is still listed in the
catalogue's baseline and moves here as it is written up.

## What a person can do

- See first messages from people they did not choose, as requests: one per sender, with the sender's card held (its
  name shown as unverified) and the turns they sent. Known senders are let on as before: own devices, members of a
  circle the person is in, contacts in the book, and anyone the person wrote to first.
  Known is asked of the persona written to: a contact of another persona is a stranger to it, whatever that one wrote,
  and a delivery receipt is signed by the persona the contact is filed under (`personaWallContact.relay.test.js`).
- A person two of your personas know is two contacts, each with its own row, thread and pair circle; hiding, deleting or
  changing one leaves the other. The list says on each row which persona it is. A contact given to another persona takes
  its thread along. One id names both, the person and whose contact (`apps/basis/src/v2/contactId.js`; the book keeps one
  row per persona and person); held by `personaTwoContacts.relay.test.js`.
- A pair circle stays two people (Frits 2026-12-27): the admitting device refuses a third (`pair-full`, in
  `groupRedeem.js`, said by the code check after its "no code here"), the joining side leaves a pair circle that holds
  anyone else (`pairRoster.js`, `pairOthersCount`; another of its own selves is not anyone else), and a member that sees
  a held pair circle's roster grow past two leaves it (`pairPastTwo.js`, on every membership move); held by
  `groupRedeemPairStaysAPair.test.js`, `pairRoster.test.js` and `pairPastTwo.test.js`.
- Accept a request: the held card becomes a contact (as a scanned card does) and the held messages move into the
  thread, in order. A circle member's request has no card: Accept makes them a contact by the name they have in the
  circle (Accept is the choice). A stranger's request without a card adds no one to the book. (The Contacten section that offers it is still being built.)
- Choose, per persona, who may write first: `request` (the default for a person) or `open` (anyone, within the
  stranger budgets; the default for a bot, and the feedback persona's).
- Choose, per persona, whether people in its circles may write to it first (default on). On: a member of one of THAT
  persona's circles, as this device's own roster shows them, gets a thread but no contact row; answering them makes
  them a contact. Off: their first private message is a request. Circles of another persona do not count.
  Switched off after a member already wrote: answered, they are a contact and let on; never answered, their next
  message is a request without a card, shown by their name in the circle, and accepting it moves the messages into the
  thread without a book row (the row comes when the person answers).
  Both choices are on each persona's card in the persona's editor (the persona button → Aanpassen, web and phone), each saying what it does.
- Ignore a request: it stays, marked, later messages still land on it, and it can still be accepted. The sender sees
  nothing different.
- Never lose a message at the door: a message the request cannot hold as it came (no card, a card naming someone else,
  a file, too large) is held anyway without what it could not keep, and the refusal is in the device's log with its
  reason (`apps/basis/src/v2/refusalLog.js`, the door's codes held against their sources by
  `refusalCodesCoverTheDoor.test.js`).
- Block someone, on this device: `/block`. Direct contact only: their direct messages, requests, files and answers are
  refused before anything is kept, and a direct message to them is refused with the reason. Circles are untouched (their
  posts still arrive, yours still reach them); the block covers every address the identity link knows for them.

## Where it lives

- The contact book: `contact` rows on the person's own-devices store, one per (self, contact):
  `apps/pinboard/src/lib/ContactBook.js`.
- A contact's NKN address: the one their card names and proves both ways, the card key signing the address and the
  NKN key (the address) signing the card key (`personaNkn.js`; `contactCard.js` keeps it only then),
  on the row as `nknAddr`; a newer card replaces it, one without it clears it. The router sends to it over NKN (the
  agent's one view of peer addresses, `peerAddressView.js`), and the agent binds it to the card's key, proven, at connect and
  after a card is taken (`addContactFromQr`, `acceptMessageRequest`), so a line from it is that contact's. A bind never
  moves an address already bound to another key.
- A persona's own NKN client greets and answers with that persona's key only; with none registered nothing is sent
  (`personaClientKey` in `createSecureAgent.js`, held by `personaNknSend.test.js`), and sends to the
  NKN address of a contact filed under that persona, never one only another persona knows (`peerAddressView.js`,
  `peerAddressView.test.js`, `nknContactByCard.test.js`).
- A second persona joins a circle with a pod over NKN alone (`makeSendGroupRedeemRequest`; an invite that names a relay is asked over it);
  the admin takes the key that signed the request as the joiner's name (`makeHandleGroupRedeemRequest`), and the NKN
  address stays off the roster. Held by `nknJoin.test.js`, on a simulated network and without a working pod. A block
  holds for the key that signed too, whatever address someone writes from (`directDoors.js`).
- NKN is switched on by the person (decision 2026-12-03): per contact for an hour, a day, a week or always, for "my own
  devices" with the same periods, and for the persona itself always. The choices are this device's own, sealed
  (`nknSwitch.js`); one reader says whether NKN is on for a persona, and the persona's client follows it
  (`nknFollow.js`). Screens read and flip them through `household.getNknChoices` and `household.setNknChoice`, which also
  say when nobody can reach the person (no connection point and NKN off). Sharing a card, each route on it is a tick and
  one stays (`cardRoutes.js`, `getContactShareQr`'s `routes`).
- A card's connection points: named on the add sheet before the add (`cardPointOnAddSheet`) and tried right after it
  (`agent.cardPointAnswers`). A point on the person's own network is left out unless she chooses it for that contact
  only (`takeUpCardPointOnSheet`, kept on the row as `pointsChosen`, read by `contactRelayScope`); a device without a
  point of its own takes the card's point as its own only with her yes (`adoptInheritedPoint`, `adoptPointQuestion`).
- Requests: `message-request` rows on the same store, beside the book and never in it, one per (self, sender):
  `apps/pinboard/src/lib/MessageRequests.js`. The type (`packages/item-types/src/types/messageRequest.js`) is an
  own-devices type; its held turns are a set that grows by union between the person's devices (keyed by message id,
  timed by the sender), pruned by a floor that merges by its maximum. Bounded by internal params: requests per self,
  turns per request, text per request, how long an ignored request is kept after its last turn. Files are never held.
- The door: `apps/basis/src/v2/messageRequestDoor.js` (over the stranger budgets of `inboundAdmission.js`), composed by
  the contact channel on every shell (seam `contact-channel-requests`); the agent's `messageRequests` answers the
  persona's policy for the address a turn arrived on. Accept: `apps/basis/src/v2/messageRequestAccept.js`. The policy:
  the profile property `firstMessages` (`packages/agent-registry/src/firstMessages.js`).
- The two choices on a persona's card: `apps/basis/src/v2/firstContact.js` (the controls, read through the registry's
  readers, so the defaults live once), carried on each card by `buildMijViewModel`, painted by web `circleMij.js` and
  mobile `CircleMijScreen.js`; written through `agents.setProfileProperty` on that persona (the op the agent's own
  setters use).
- Shared contact links: `shared-card` rows on the same store, one per link handed out, for the persona shared as:
  `apps/pinboard/src/lib/SharedCards.js` (type `packages/item-types/src/types/sharedCard.js`, own-devices). Each
  "Share my contact" mints a new 128-bit token; its first opener is let on, anyone after is a request. The use is a
  first-wins claim (the store's claim channel), so the person's devices agree on one opener. Bounded by internal params:
  how long a link lives, how many unused links a persona keeps. The link carries the token in its fragment after the
  card (`apps/basis/src/v2/contactCardLink.js`); the opener's contact row keeps it (`linkToken`) and the first turn to
  them carries it inside the person seal, then drops it. The door (`messageRequestDoor.js`, `useLink` / `letOnByLink`
  on the agent's `messageRequests`) gives the first opener the circle member's treatment: a thread, no book row until
  the person answers; Contacten names them from the card their turn carried (`nameLinkOpeners`). Reachable by a link
  lasts as long as the link: an opener the person never answered is a requester again once the link's row expires
  (30 days; an expired row goes on the next share), so answering is what keeps them.
- Questions about what a person offers: `offering-ask` rows on the same store, one per question, for the persona it
  was put to: `apps/pinboard/src/lib/OfferingAsks.js` (type `packages/item-types/src/types/offeringAsk.js`,
  own-devices). Accept, answer and decline are state on the row (`decideOfferingAsk`); the list is
  `listOfferingAsks`. Never in a circle's store, which syncs to every member. A question arrives as a field on a
  private turn, behind the contact door: `apps/basis/src/v2/offeringAskTurn.js` (`agent.offeringAsks`, handed to the
  contact channel by every shell) keeps it, or leaves it among the messages with a remark. An accept or an answer goes
  back as a turn; what the person asked others is a row with `to` on it. A member's question never counts against the
  stranger budgets; one the door still cannot let on comes back to its sender as `undelivered`. The Ask button under a member's offering
  (web and phone: the member card, the matches under an ask, the noticeboard) sends it through `sendOfferingAsk`. Proof: `apps/basis/test/v2/offeringAskArrives.relay.test.js`.
- The block set: the secure agent's (`packages/secure-agent/src/mute.js`, enforced in `createSecureAgent.js` at the
  hello gate, on receive and on send), reached through basis's `mute` / `unmute` / `muted` ops.

<!-- catalogue-ops
pinboard: holdMessageRequest listMessageRequests acceptMessageRequest ignoreMessageRequest removeMessageRequest
pinboard: listOfferingAsks decideOfferingAsk
pinboard: mintSharedCard listSharedCards withdrawSharedCard useSharedCard clearContactLinkToken
household: getNknChoices setNknChoice
-->

## Proof

- `apps/basis/test/nknContactByCard.test.js` — two people who swapped cards reach each other over NKN alone: the line
  leaves for the card's NKN address and the receiver takes it as the card's key, both ways.
- `apps/basis/test/v2/firstContactControls.test.js` — the two controls, their words in both languages, the registry's
  defaults per persona card, and both shells writing them for that persona through the waist.
- `apps/basis/test/messageRequestDoor.relay.test.js` — a stranger's first turn is a request with no row, no pair circle
  and no thread turn; accept; a chosen contact lands as before; someone the person wrote to first is not a request.
- `apps/basis/test/messageRequestPersona.relay.test.js` — each persona's own policy decides, and a request is filed
  under the persona the message was written to.
- `apps/basis/test/alphaFeedbackPath.relay.test.js` — a tester's feedback reaches the open feedback persona's box.

- `apps/pinboard/test/messageRequests.test.js` — a first turn is held and writes no book row; turns land once each, in
  order; a card that does not decode or names someone else is refused; files refused; each bound drops the oldest;
  ignore keeps the request and later turns still land; an ignored request expires; requests are per self.

## Decided not to build (yet)

- A request is not a book row with a flag: every reader of the book would have to filter it, and the one that forgets
  makes a stranger a contact.
- A block does not stop a sender who makes a fresh key; the stranger budgets are the defence there.
- Requests are bounded per self; a flood of fresh keys past that bound evicts the oldest OPEN requests once the ignored
  ones are gone, so a real first message can be lost under a flood. The stranger budgets (turns per key per day, all
  strangers per hour) are the defence; nothing beyond them.
- On accept, the held turns go onto the thread ordered by the SENDER's time (their clock, not this device's arrival).
- A persona whose policy is `open` also takes files and threaded answers from someone it does not know: intended for the
  feedback persona (a tester sends a screenshot).
- An address the door cannot place on one of the device's personas is decided as `request`, never by the primary
  persona's policy.
- Whether the person wrote to a sender first is read from the threads on each stranger's turn; within the stranger
  budgets that is cheap, and a memo comes only if it shows.

## Open rows

- Message requests, steps 2–7: the door, accept, the circle co-member setting, receipts to accepted contacts only, the
  Contacten section, the two-phone walk.

## Decisions that bind this area

- [decisions.md](../decisions.md): 2026-11-12, a first message from someone you did not choose is a request; the persona
  decides who may write first.
