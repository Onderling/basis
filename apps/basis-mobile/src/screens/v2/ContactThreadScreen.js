/**
 * basis-mobile v2 — contact DM thread (feedback-extension, mobile parity).
 *
 * RN mirror of web's `renderContactThread` + the circleApp DM glue. Sends a turn
 * over the SHARED contact-thread channel (`bundle.contactChannel` → sa.peer →
 * mdns/relay/nkn) and renders the async reply that arrives via the shared
 * `contactReplyInbox` (ChatScreen's peer router pushes into it). Message state is
 * platform glue (React state); the channel contract is shared web≡mobile.
 */
import { contactParts } from '../../../../basis/src/v2/contactId.js';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Image, View, Text, Pressable, ScrollView, StyleSheet, Alert } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { presendFloorFor } from '../../../../basis/src/v2/presendFloor.js';
import { contactSendRoute } from '../../../../basis/src/v2/contactsSource.js';
import { PERSONA_BUTTON_SIDE_CLEARANCE } from './fab.js';
import { contactSealChecking, followContactSeal } from '../../../../basis/src/v2/contactSealMark.js';
import { earlierRoomMessages } from '../../../../basis/src/v2/nearbyKept.js';
import { createComposerCommands } from '../../../../basis/src/v2/composerCommands.js';
import { t } from '../../core/localisation.js';
import { sectionsOf } from '../../../../basis/src/v2/screenSections.js';
import { fileLineOf } from '../../../../basis/src/v2/fileKind.js';   // a file's line: icon, name, kind word, size (both shells)
import { saveFileToChosenPlace, fileSaveWords } from '../../core/fileSave.js';
import { useTheme } from './themeContext.js';
import { subscribeContactReplies } from '../../core/contactReplyInbox.js';
import FaceView from './FaceView.js';
import ChoiceSheet from './ChoiceSheet.js';
// L125 — "what does this contact see of you?", beside Verbergen (web parity)
import { useContactLensSheet } from '../../../../basis/src/rn/ContactLensSheet.js';
import { contactNknState, contactNknArgs, CONTACT_NKN_CHOICES, CONTACT_NKN_ASK } from '../../../../basis/src/v2/contactNkn.js';
import { personaOfContact } from '../../../../basis/src/v2/contactPersona.js';
// L114 — delete as a relationship act (hide + leave the pair circle), and the words above a returning turn (web parity)
import { heldNoteKey, heldNoteDismissable } from '../../../../basis/src/v2/heldNote.js';
import { offeringFieldsOf, offeringTurnLine } from '../../../../basis/src/v2/offeringAskTurn.js';
import Btn from './Btn.js';
import { deleteContact, returnedMarkerKey } from '../../../../basis/src/v2/contactDelete.js';
import { contactThreadSelfFor } from '../../../../basis/src/v2/contactLens.js';
import { unregisterCircleAddressesOnRelays } from '../../../../basis/src/v2/circleAddressRegistration.js';
import { nameShown } from '../../../../basis/src/v2/personLabel.js';
import { basisManifest } from '../../../../basis/src/index.js';
import { attachEntriesFor } from '../../../../basis/src/v2/attachEntries.js';
import { settleContactAttach } from '../../../../basis/src/v2/contactAttachOutcome.js';
import { trackContactTurn } from '../../../../basis/src/v2/contactTurnDelivery.js';
import { reachShareNotice, nearbyNoticeText } from '../../../../basis/src/v2/nearbyRoomBinding.js';   // what a card share says: shared, or why not
import DeliveryChip from '../../rn/DeliveryChip.js';
import ThemedTextInput from './ThemedTextInput.js';   // every text input's colours come from the theme (lint-themed-inputs)

// `onRead` — the host's seen-mark: called for every inbound turn painted while this thread is open (web parity).
// `deliveryStateMap` — the SHARED per-message map (App.js owns it; receipts land there): my own bubbles read it.
export default function ContactThreadScreen({ bundle, contact, onBack, onRead, resolvePicture = null, draft = '', deliveryStateMap = null, onOpenPoints = null, onMoved = null }) {
  const onReadRef = useRef(onRead); onReadRef.current = onRead;
  const theme = useTheme();
  const insets = useSafeAreaInsets();   // clear the status bar, as the launcher does
  const styles = useMemo(() => makeStyles(theme, insets), [theme, insets]);
  const channel = bundle?.contactChannel ?? null;
  const registry = bundle?.contactSkills ?? null;
  const contactId = contact?.contactId;
  const peerAddr = contact?.peerAddr ?? contactParts(contactId).webid;
  // where a turn goes: a co-member shown from the peer graph is written to at their circle address (the send gate)
  const sendTo = useMemo(() => contactSendRoute(contact, peerAddr), [contact, peerAddr]);
  // THE SAME "+" AS A CIRCLE'S COMPOSER (web parity): the projector's contact-scoped entries, each run as an op addressed
  // to this contact (a file today). A walk found no way to send a file here but the `/send-file` slash.
  const contactAttach = useMemo(() => attachEntriesFor({ manifestsByOrigin: { basis: basisManifest }, scope: 'contact' }), []);
  const [attachOpen, setAttachOpen] = useState(false);
  const runContactAttach = useCallback(async (entry) => {
    setAttachOpen(false);
    let r = null;
    try { r = await bundle?.callSkill?.(entry.appOrigin ?? 'basis', entry.opId, { peer: peerAddr, contactId }); } catch (err) { r = { error: err?.message ?? String(err) }; }
    // the shared settle step: the sent file joins our side of the thread; a line only when the bubble cannot say it
    const { file, messageId, state, say } = await settleContactAttach(r, { channel, contactId, peerAddr, t });
    // the sent file's state goes on the same map every own bubble reads, so its chip paints as a typed turn's does
    if (file) { if (state) { try { deliveryStateMap?.set?.(messageId, state); } catch { /* mirror */ } } setMessages((prev) => [...prev, { id: mkId(), origin: 'user', text: '', messageId, file }]); }
    if (say) Alert.alert(say);
  }, [bundle, channel, contactId, peerAddr, deliveryStateMap]);
  const name = nameShown(contact, t, { ids: [contactId] });   // the stamped label, else "someone" — never the key
  // The pre-send floor this contact declared (its card → the roster row): the channel applies it on
  // every turn; the header says so before the person types. web≡mobile with contactThread.js.
  const floor = useMemo(() => presendFloorFor(contact), [contact]);
  // What a direct message to this contact is sealed to — the agent's own seal resolution, painted in the header
  // (web parity — showContactThread does the same). Decided async after the first paint: no mark until then.
  // the neutral "checking" line until the status read lands: an empty header is the strong case (web the same)
  const [sealedMark, setSealedMark] = useState(contactSealChecking);
  // the seal's words, open after a tap (the weaker line's explanation, or the strong case on a tap on the name)
  const [sealNote, setSealNote] = useState(null);
  const toggleSealNote = useCallback((text) => setSealNote((cur) => (cur === text ? null : text)), []);
  // NKN FOR THIS PERSON (contactNkn.js, web parity): from the agent's one view; a pick goes through household.setNknChoice
  const nknPersona = personaOfContact(contact);
  const [nkn, setNkn] = useState(null);
  const [nknAskClosed, setNknAskClosed] = useState(false);
  const loadNkn = useCallback(async () => {
    let view = null;
    try { view = await bundle?.callSkill?.('household', 'getNknChoices', nknPersona && nknPersona !== 'default' ? { persona: nknPersona } : {}); } catch { view = null; }
    setNkn(contactNknState({ row: contact, contactId, view }));
  }, [bundle, contact, contactId, nknPersona]);
  useEffect(() => { loadNkn(); }, [loadNkn]);
  const setNknChoice = useCallback(async (choice) => {
    const args = contactNknArgs({ contactId, choice, persona: nknPersona });
    if (!args) return;
    try { await bundle?.callSkill?.('household', 'setNknChoice', args); } catch { /* the view below says what holds */ }
    await loadNkn();
  }, [bundle, contactId, nknPersona, loadNkn]);
  // the ⋯ menu and the NKN period picker: one sheet, painted with every choice (Android's alert holds three buttons)
  const [sheet, setSheet] = useState(null);   // null | 'more' | 'nkn'
  const pickNkn = useCallback(() => { setSheet('nkn'); }, []);
  useEffect(() => {
    // no resolution here, a read that failed or one that does not land within the register's wait is the weaker case:
    // silence means the strong one (the shared follower decides; web the same)
    setSealedMark(contactSealChecking());
    return followContactSeal({ statusFor: bundle?.agent?.contactSeal?.statusFor, peerAddr, contactId, paint: setSealedMark });
  }, [bundle, peerAddr, contactId]);
  // the bot's skills, shown as in-thread quick actions (dispatched to
  // the bot via the registry, distinct from a conversational turn).
  const skills = registry?.skillsFor?.(contactId) ?? [];
  // The typed door, over the SAME seam every other composer uses. What it offers is what this peer
  // exposes — a bot is a contact, so this is also "what can this bot do". Replaced a hand-written
  // `/skill args` parser that did the same job in one place only.
  const commands = useMemo(() => createComposerCommands({ kind: 'contact', skills }), [skills]);

  // A thread may open WITH its first lines — the ask that was answered and the answer (Nearby).
  const [messages, setMessages] = useState(() => (Array.isArray(contact?.seed) ? contact.seed : []));
  const seeded = Array.isArray(contact?.seed) ? contact.seed.length : 0;
  // Rehydrate the DURABLE thread on open (web parity: showContactThread does the same): the channel says what the
  // thread holds.
  useEffect(() => {
    let alive = true;
    (async () => {
      if (typeof channel?.history !== 'function') return;
      try {
        const durable = await channel.history(contactId, peerAddr);
        // a Nearby visit this person's card linked: 'earlier, in the room', kept on this device only
        let earlier = [];
        try { earlier = earlierRoomMessages(bundle?.agent?.earlierInTheRoom?.(peerAddr ?? contactId) ?? [], t); } catch { earlier = []; }
        if (!alive || (durable.length === 0 && earlier.length === 0)) return;
        // the history goes ABOVE the lines the thread opened with (its seed); a thread already written in stays as it is
        const fromDisk = [...earlier, ...durable].map((m) => ({
          id: mkId(), origin: m.origin, text: m.text ?? '',
          ...(m.messageId ? { messageId: m.messageId } : {}),   // the id the turn was sent under: what its chip is keyed by
          ...(m.buttons ? { buttons: m.buttons } : {}),
          ...(m.replyTo ? { replyTo: m.replyTo } : {}),
          ...(m.file ? { file: m.file } : {}),
          ...(m.returned ? { returned: true } : {}),
          ...(m.held ? { held: m.held } : {}),   // a turn held after a refusal: what it could not keep (heldNote.js)
          ...offeringFieldsOf(m),   // a question about an offering, or its answer: the line above the words
        }));
        setMessages((prev) => (prev.length > seeded ? prev : [...fromDisk, ...prev]));
      } catch { /* best-effort — an empty thread is the honest fallback */ }
    })();
    return () => { alive = false; };
  }, [channel, contactId, peerAddr, seeded]);
  // Rung 4 (nearby threads): "share how to reach me" + the other side's ask-back bar.
  const room = bundle?.nearbyRoom ?? null;
  const [pendingReach, setPendingReach] = useState(() => room?.pendingReachFrom?.(peerAddr) ?? null);
  useEffect(() => {
    if (typeof room?.subscribeToReach !== 'function') return undefined;
    return room.subscribeToReach((r) => { if (r?.from === peerAddr) setPendingReach(r); });
  }, [room, peerAddr]);
  // the press itself goes down with it: sharing how to reach me happens only from a press on these two
  const shareReach = async (wantBack, trigger, event) => {
    const r = await room?.shareReach?.(peerAddr, { wantBack, press: { trigger, event } });
    const said = reachShareNotice(r);   // shared, or why not (a refused share is said, never silent)
    if (r?.ok) { room?.settleReach?.(peerAddr); setPendingReach(null); }
    if (said) setMessages((prev) => [...prev, { id: mkId(), origin: r?.ok ? 'user' : 'bot', text: nearbyNoticeText(said, t) }]);
  };
  // a draft to start with (the feedback door's prefill) — the person reads it, writes on, and sends it themselves
  const [input, setInput] = useState(typeof draft === 'string' ? draft : '');
  // …and what to offer while the command word is being typed (closes as soon as a space is typed).
  const suggestions = useMemo(
    () => (input.startsWith('/') ? commands.suggest(input) : []), [commands, input]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  // My own bubbles read the shared delivery map; a change there (the verdict, a receipt) redraws this screen. The send
  // path bumps it itself through the map, so one subscription covers every writer.
  const [, setDeliveryTick] = useState(0);
  useEffect(() => {
    if (typeof deliveryStateMap?.subscribe !== 'function') return undefined;
    return deliveryStateMap.subscribe(() => setDeliveryTick((n) => n + 1));
  }, [deliveryStateMap]);
  // Retry re-sends the same turn under the same id (the channel dedups the fan; the receiver dedups by id).
  const onRetryDelivery = useCallback((msgId) => {
    const m = messages.find((x) => x.messageId === msgId && x.origin === 'user' && !x.file);
    if (!m || !channel) return;   // a file retries through its own op; a turn that is not mine has nothing to retry
    if (sendTo.blocked) return;
    const { sent } = channel.sendTurn({ peerAddr: sendTo.to ?? peerAddr, threadId: contactId, text: m.text, messageId: msgId, floor });
    trackContactTurn({ messageId: msgId, sent, deliveryMap: deliveryStateMap }).catch(() => {});
  }, [messages, channel, peerAddr, sendTo, contactId, floor, deliveryStateMap]);
  // Verbergen / Tonen (L106, web parity — contactThread.js's header control): every person gets the control — a
  // contact from the book, and a stranger who wrote to me (hiding them puts them in the book, hidden). A bot
  // does not: a bot is removed, not hidden. `null` keeps the header without it. The mark is the book's — the ONE
  // pinboard op changes it, on every device of the person; a message from the contact does the same as Tonen.
  const hideable = !!contact && !contact.isBot;
  // who you are in this thread (the persona this contact knows): the header's avatar, top right (web parity)
  const [selfHere, setSelfHere] = useState(null);
  useEffect(() => {
    if (!hideable || typeof bundle?.callSkill !== 'function') return undefined;
    let alive = true;
    contactThreadSelfFor({ callSkill: bundle.callSkill, row: contact, t }).then((s) => { if (alive) setSelfHere(s); }).catch(() => {});
    return () => { alive = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hideable, contactId]);
  const [hidden, setHidden] = useState(() => (hideable ? contact.hidden === true : null));
  const toggleHidden = useCallback(async () => {
    if (hidden === null || typeof bundle?.callSkill !== 'function') return;
    const next = !hidden;
    try {
      const r = await bundle.callSkill('pinboard', 'setContactHidden', { webid: contactId, hidden: next });
      if (r?.error) throw new Error(r.error);
      setHidden(next);
    } catch { setError(true); }
  }, [hidden, bundle, contactId]);
  const lens = useContactLensSheet({
    callSkill: bundle?.callSkill, pairCircleIdOf: bundle?.pairRoster?.pairCircleIdFor, shareRelease: bundle?.shareCircleRelease, t, theme,
  });
  const openLens = useCallback(async () => {
    const r = await lens.openLens(contactId, contact?.name).catch(() => ({ saved: false }));
    if (r && !r.saved) setError(true);
    else if (r && r.contactId !== contactId) onMoved?.(r.contactId);   // another persona's contact now: its thread, there
  }, [lens, contactId, contact, onMoved]);
  // DELETE (L114): asked first — the confirm is the undo — then hide + leave the pair circle.
  const confirmDelete = useCallback(() => {
    const who = name;
    Alert.alert(t('circle.contacts.delete_title', { name: who }), t('circle.contacts.delete_body', { name: who }), [
      { text: t('circle.contacts.lens.cancel'), style: 'cancel' },
      { text: t('circle.contacts.delete_confirm'), style: 'destructive', onPress: async () => {
        const agent = bundle?.agent;
        const pairCircleId = (await bundle?.pairRoster?.pairCircleIdFor?.(contactId)) ?? null;
        const r = await deleteContact({
          agent, callSkill: bundle?.callSkill, contactWebid: contactId, pairCircleId,
          unregister: pairCircleId ? () => unregisterCircleAddressesOnRelays({
            relays: agent?.relays?.list?.() ?? [], relaysOf: (cid) => agent?.relaysFor?.(cid) ?? null, circleIds: [pairCircleId],
            circleAddressFor: (cid) => agent?.circleAddressFor?.(cid) ?? null,
          }) : null,
        }).catch(() => ({ ok: false }));
        if (r.ok) onBack?.(); else setError(true);
      } },
    ]);
  }, [bundle, contact, contactId, onBack]);
  // THE ⋯ (Frits, the UX sitting: "I do like the dot menu"): Hide / Show with what hiding is and is not, and Delete; the
  // platform's own sheet (web: a small menu under the ⋯)
  const openMore = useCallback(() => { setSheet('more'); }, []);
  const sheetChoices = sheet === 'nkn'
    ? CONTACT_NKN_CHOICES.map((c) => ({ key: c, label: t(`circle.nkn.choice_${c}`), checked: c === nkn?.choice, onPress: () => { setNknChoice(c); } }))
    : [
      { key: 'hide', label: t(hidden ? 'circle.contacts.unhide' : 'circle.contacts.hide'), onPress: () => { toggleHidden(); } },
      // NKN for this person: only when their card names an NKN address (web parity: the menu's switch)
      ...(nkn ? [{ key: 'nkn', label: t('circle.nkn.contact_label'), onPress: () => pickNkn() }] : []),
      { key: 'delete', label: t('circle.contacts.delete'), destructive: true, onPress: () => confirmDelete() },
    ];
  const scrollRef = useRef(null);

  // Route inbound replies for THIS thread (by threadId echo, else sender addr).
  useEffect(() => {
    return subscribeContactReplies((reply) => {
      // …by the PERSON the channel resolved (a turn over the pair route comes from their per-circle address), by
      // the echoed thread id (a bot), or by the sender address (an older wire).
      const forThis = channel?.isOfThread?.(reply, contactId, peerAddr) === true;
      if (!forThis) return;
      // The turn that brought a hidden contact back says so (`returned`, web parity): the row is shown again,
      // and the marker paints above this bubble. A DIRECT arrival is pushed before its persist decides that, so
      // the decision follows as a marker-only push naming the same turn: mark the bubble already on screen.
      if (reply.returned === true) setHidden((h) => (h === null ? null : false));
      if (reply.origin !== 'user' && !reply.markerOnly) { try { onReadRef.current?.(); } catch { /* the badge, not the message */ } }   // read as it arrives
      if (reply.markerOnly === true) {
        setMessages((prev) => {
          const i = reply.messageId ? prev.findIndex((m) => m.messageId === reply.messageId) : -1;
          const at = i >= 0 ? i : prev.length - 1;
          if (at < 0) return prev;
          const next = prev.slice(); next[at] = { ...next[at], returned: true }; return next;
        });
        return;
      }
      setMessages((prev) => [...prev, {
        id: mkId(), origin: reply.origin === 'user' ? 'user' : 'bot', text: reply.text ?? '', buttons: reply.buttons,
        ...(reply.messageId ? { messageId: reply.messageId } : {}),
        ...(reply.replyTo ? { replyTo: reply.replyTo } : {}),
        ...(reply.file ? { file: reply.file } : {}),
        ...(reply.returned === true ? { returned: true } : {}),
        ...(reply.held ? { held: reply.held } : {}),
        ...offeringFieldsOf(reply),
      }]);
    });
  }, [channel, contactId, peerAddr]);

  // the remark on a question that could not go to the list, put away: off the stored turn, then off the screen
  const dismissNote = useCallback((m) => {
    channel?.dismissNote?.(m.messageId)?.then?.((gone) => {
      if (gone) setMessages((prev) => prev.map((x) => (x.id === m.id ? { ...x, held: undefined } : x)));
    })?.catch?.(() => {});
  }, [channel]);

  // Dispatch a named skill to the bot (registry → sendA2ATask) + append the reply.
  const runSkill = useCallback(async (skillId, args = {}) => {
    if (!registry) return;
    setError(false);
    setMessages((prev) => [...prev, { id: mkId(), origin: 'user', text: `/${skillId}` }]);
    setBusy(true);
    try {
      const res = await registry.callSkill(contactId, skillId, args);
      const text = replyTextFromResult(res);
      if (text) setMessages((prev) => [...prev, { id: mkId(), origin: 'bot', text }]);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }, [registry, contactId]);

  const onSend = useCallback(async () => {
    const text = input.trim();
    if (!text || !channel) return;
    setInput('');
    // A command this peer offers → dispatch it; anything else (including a `/` line they do not expose)
    // is a conversational turn, because in a conversation a slash is sometimes just a slash.
    const cmd = commands.parse(text);
    if (cmd) { await runSkill(cmd.opId, cmd.rest ? { text: cmd.rest } : {}); return; }
    // The echo is what LEFT the device: with a floor, the redacted text. The bubble carries the send's state from here
    // on (pending → the verdict; a receipt moves it further): no "versturen…" line and no error line for a typed turn —
    // the chip says it, and a tap on it retries (web parity: showContactThread's onSend).
    if (sendTo.blocked) return;   // the line under the thread says why; nothing leaves
    let turn;
    try { turn = channel.sendTurn({ peerAddr: sendTo.to ?? peerAddr, threadId: contactId, text, floor }); }
    catch { setError(true); return; }   // the turn never got an id: nothing is on screen to carry a state
    setMessages((prev) => [...prev, { id: mkId(), origin: 'user', text: turn.text, messageId: turn.messageId }]);
    await trackContactTurn({ messageId: turn.messageId, sent: turn.sent, deliveryMap: deliveryStateMap });
  }, [input, channel, peerAddr, sendTo, contactId, commands, runSkill, floor, deliveryStateMap]);

  return (
    <View style={styles.wrap} testID="contact-thread-screen">
      <View style={styles.header}>
        <Pressable onPress={onBack} accessibilityRole="button" testID="contact-thread-back">
          <Text style={styles.back}>{t('circle.contacts.back')}</Text>
        </Pressable>
        {/* The contact's face beside their name (web parity: contactThread's header slot) — so the person you
            opened is visibly the person you tapped in Contacten. */}
        <FaceView row={contact ?? { name }} size={26} resolvePicture={resolvePicture} />
        <Pressable style={styles.titleTap} onPress={sealedMark ? () => toggleSealNote(t(sealedMark.nameKey)) : undefined}
          accessibilityRole={sealedMark ? 'button' : 'text'} testID="contact-thread-title">
          <Text style={styles.title} numberOfLines={1}>{t('circle.contacts.thread_title', { name })}</Text>
        </Pressable>
        {/* who you are here, top right: its tap opens the lens (which persona they know, and how much); then the ⋯ with
            the acts on the contact. One row that the title gives way to (web parity: contactThread's header). */}
        {hidden !== null ? (
          <Pressable onPress={openLens} accessibilityRole="button" testID="contact-thread-self"
            accessibilityLabel={t('circle.contacts.self_here', { name: selfHere?.name ?? t('circle.switcher.you') })}>
            <FaceView row={{ name: selfHere?.name ?? t('circle.switcher.you') }} size={26} />
          </Pressable>
        ) : null}
        {hidden !== null ? (
          <Pressable onPress={openMore} accessibilityRole="button" testID="contact-thread-more" accessibilityLabel={t('circle.contacts.more')} style={styles.more}>
            <Text style={styles.moreText}>⋯</Text>
          </Pressable>
        ) : null}
      </View>
      {/* The mark and the contact's actions get a row of their own that WRAPS: in one row with the title they ran
          past a phone's edge and could not be tapped — hiding, inspecting and deleting a contact did not exist. */}
      <View style={styles.actions} testID="contact-thread-actions">
        {/* the seal: nothing in the normal case (sealed to the person); the weaker case one plain line, its words
            behind a tap (the shared contactSealMark decides; web the same) */}
        {sealedMark?.header ? (
          <Pressable onPress={() => toggleSealNote(t(sealedMark.header.explainKey, { name }))} accessibilityRole="button"
            accessibilityLabel={t(sealedMark.header.key)} testID="contact-thread-sealed">
            <Text style={styles.sealed}>{`${t(sealedMark.header.key)} \u203A`}</Text>
          </Pressable>
        ) : null}
      </View>
      {sealNote ? <Text style={styles.sealNote} testID="contact-thread-seal-note">{sealNote}</Text> : null}
      {lens.sheet}
      <ChoiceSheet visible={!!sheet} onClose={() => setSheet(null)} choices={sheetChoices}
        title={sheet === 'nkn' ? t('circle.nkn.contact_label') : name}
        note={sheet === 'more' ? t('circle.contacts.hide_note') : null}
        testID={sheet === 'nkn' ? 'contact-thread-nkn' : 'contact-thread-more-sheet'} />
      {floor ? (
        <Text style={styles.floor} testID="contact-thread-floor">{`🛡 ${t('circle.contacts.presend_floor')}`}</Text>
      ) : null}
      {/* NKN for this person: the question when their card names NKN only and it is off for them, else an ended period */}
      {nkn?.ask && !nknAskClosed ? (
        <View style={styles.nknAsk} testID="contact-thread-nkn-ask">
          <Text style={styles.nknAskText}>{t('circle.nkn.ask')}</Text>
          <View style={styles.nknAskRow}>
            {CONTACT_NKN_ASK.map((c) => (
              <Pressable key={c} onPress={() => setNknChoice(c)} accessibilityRole="button" style={styles.nknAskBtn} testID={`contact-thread-nkn-${c}`}>
                <Text style={styles.nknAskBtnText}>{t(`circle.nkn.choice_${c}`)}</Text>
              </Pressable>
            ))}
          </View>
          {typeof onOpenPoints === 'function' ? (
            <Pressable onPress={onOpenPoints} accessibilityRole="button" testID="contact-thread-nkn-always">
              <Text style={styles.nknAskLink}>{t('circle.nkn.ask_always')}</Text>
            </Pressable>
          ) : null}
          <Pressable onPress={() => setNknAskClosed(true)} accessibilityRole="button" testID="contact-thread-nkn-later">
            <Text style={styles.nknAskLink}>{t('circle.nkn.ask_not_now')}</Text>
          </Pressable>
        </View>
      ) : nkn?.ended ? (
        <Text style={styles.floor} testID="contact-thread-nkn-ended">{t('circle.nkn.contact_ended')}</Text>
      ) : null}

      <ScrollView keyboardShouldPersistTaps="handled"
        ref={scrollRef}
        style={styles.log}
        contentContainerStyle={{ paddingVertical: 8, gap: 8 }}
        onContentSizeChange={() => scrollRef.current?.scrollToEnd?.({ animated: true })}
      >
        {messages.map((m) => (
          <React.Fragment key={m.id}>
          {/* The turn that brought a hidden contact back carries the mark: a SYSTEM line above its bubble —
              "Je had dit contact verborgen." — neither side's bubble. web≡mobile with contactThread.js. */}
          {returnedMarkerKey(m, contact?.deletedAt ?? null) ? (
            <Text style={styles.system} testID={`contact-returned-${m.id}`}>{t(returnedMarkerKey(m, contact?.deletedAt ?? null))}</Text>
          ) : null}
          {/* A turn the door held after a refusal says what it could not keep (the text cut, a file left off): one plain
              line on that turn, so the person does not take it for the whole message. web≡mobile with contactThread.js. */}
          {heldNoteKey(m.held) ? (
            <Text style={styles.system} testID={`contact-held-${m.id}`}>{t(heldNoteKey(m.held))}</Text>
          ) : null}
          {/* the remark on a question that could not go to the list can be put away (web: contactThread.js) */}
          {m.messageId && heldNoteDismissable(m.held) ? (
            <Btn variant="quiet" label={t('circle.contacts.held.dismiss')} testID={`contact-held-dismiss-${m.id}`} onPress={() => dismissNote(m)} />
          ) : null}
          <View style={[styles.msg, m.origin === 'user' ? styles.msgUser : styles.msgBot]}>
            <View style={[styles.bubble, m.origin === 'user' ? styles.bubbleUser : styles.bubbleBot]}>
              {/* A turn that answers a NOTICEBOARD POST says so — it lands here from a person the reader
                  may never have spoken to. web≡mobile with contactThread.js's reply marker. */}
              {m.replyTo ? (
                <Text style={styles.replyRef} testID={`contact-reply-ref-${m.id}`}>{t('circle.contacts.reply_to_post')}</Text>
              ) : null}
              {/* a question about something offered, or the answer to one, says so above its words (shared `offeringTurnLine`) */}
              {offeringTurnLine(m) ? (
                <Text style={styles.replyRef} testID={`contact-offering-ref-${m.id}`}>{t(offeringTurnLine(m).key, offeringTurnLine(m).params)}</Text>
              ) : null}
              {/* A received peer-wire file rides the turn: the bubble's DECLARED sections (`screenSections.js`), in order,
                  each by its id — an image shows itself, every file its name and size, and a way to keep it. */}
              {m.file ? sectionsOf('fileBubble').map((d) => {
                const PAINT = {
                  'file-preview': () => (m.file?.mime?.startsWith?.('image/') && m.file?.dataB64 ? (
                    <Image
                      source={{ uri: `data:${m.file.mime};base64,${m.file.dataB64}` }}
                      style={styles.fileImage}
                      resizeMode="cover"
                      testID={`contact-file-image-${m.id}`}
                    />
                  ) : null),
                  'file-meta': () => (
                    <Text style={[m.origin === 'user' ? styles.bubbleUserText : styles.bubbleBotText, styles.fileMeta]} testID={`contact-file-meta-${m.id}`}>
                      {((line) => [`${line.icon} ${line.name || t(line.kindKey)}`, line.name ? t(line.kindKey) : '', line.size].filter(Boolean).join(' · '))(fileLineOf(m.file))}
                    </Text>
                  ),
                  // keep it where the person chooses — the twin of web's Download link
                  'file-save': () => (m.file?.dataB64 ? (
                    <Pressable accessibilityRole="button" testID={`contact-file-save-${m.id}`} onPress={async () => {
                      const w = fileSaveWords(await saveFileToChosenPlace({ dataB64: m.file.dataB64, name: m.file.name, mime: m.file.mime }));
                      if (w) Alert.alert(m.file.name ?? '', t(w.key, w.params));
                    }}>
                      <Text style={[m.origin === 'user' ? styles.bubbleUserText : styles.bubbleBotText, styles.fileMeta, styles.fileSave]}>{t('circle.fileShare.download')}</Text>
                    </Pressable>
                  ) : null),
                };
                const el = PAINT[d.id]?.();
                return el ? <React.Fragment key={d.id}>{el}</React.Fragment> : null;
              }) : null}
              {m.text ? (
                <Text style={m.origin === 'user' ? styles.bubbleUserText : styles.bubbleBotText} testID={`contact-msg-${m.origin}`}>
                  {m.text}
                </Text>
              ) : null}
            </View>
            {/* My own turn's delivery state, off the shared map under the id it was sent with — the same chip a circle
                bubble carries (web ≡ mobile with contactThread.js). A turn with no id (an older live push) carries none. */}
            {m.origin === 'user' && m.messageId && deliveryStateMap ? (
              <DeliveryChip
                state={deliveryStateMap.get?.(m.messageId) ?? null}
                reason={deliveryStateMap.reasonOf?.(m.messageId) ?? null}
                relayGaveUp={deliveryStateMap.relayGaveUpOf?.(m.messageId) ?? null}
                rowId={m.messageId}
                onRetry={onRetryDelivery}
                testIDPrefix="contact-delivery"
              />
            ) : null}
          </View>
          </React.Fragment>
        ))}
        {busy && <Text style={styles.sending}>{t('circle.contacts.sending')}</Text>}
      </ScrollView>

      {sendTo.blocked ? <Text style={styles.error} testID="contact-thread-write-needs-card">{t('circle.contacts.write_needs_card', { name })}</Text> : null}
      {error && <Text style={styles.error}>{t('circle.contacts.send_failed', { name })}</Text>}

      {skills.length > 0 && (
        <View style={styles.skills}>
          {skills.map((sk) => (
            <Pressable
              key={sk.id}
              style={styles.skill}
              onPress={() => runSkill(sk.id)}
              accessibilityRole="button"
              testID={`contact-skill-${sk.id}`}
            >
              <Text style={styles.skillText}>{`/${sk.id}`}</Text>
            </Pressable>
          ))}
        </View>
      )}

      {pendingReach ? (
        <View style={styles.composer} testID="reach-ask-back">
          <Text style={{ flex: 1, color: theme.color.ink, fontSize: 13 }}>
            {t('circle.nearbyScreen.reach_ask_back', { name })}
          </Text>
          <Pressable style={styles.send} onPress={(e) => shareReach(false, 'reach-back-yes', e?.nativeEvent ?? null)} accessibilityRole="button" testID="reach-back-yes">
            <Text style={styles.sendText}>{t('circle.nearbyScreen.reach_back_yes')}</Text>
          </Pressable>
          <Pressable style={styles.send} onPress={() => { room?.settleReach?.(peerAddr); setPendingReach(null); }} accessibilityRole="button" testID="reach-back-no">
            <Text style={styles.sendText}>{t('circle.nearbyScreen.reach_back_no')}</Text>
          </Pressable>
        </View>
      ) : null}
      {/* The typed door: what this peer offers, while the command word is being typed. */}
      {suggestions.length > 0 && (
        <View style={styles.suggest} testID="contact-thread-suggest">
          {suggestions.map((e) => (
            <Pressable
              key={e.command}
              onPress={() => setInput(`${e.command} `)}
              accessibilityRole="button"
              testID={`contact-thread-suggest-${e.opId}`}
              style={styles.suggestRow}
            >
              <Text style={styles.suggestCmd}>{e.command}</Text>
              <Text style={styles.suggestHint} numberOfLines={1}>{e.hint}</Text>
            </Pressable>
          ))}
        </View>
      )}
      {attachOpen && contactAttach.length ? (
        <View testID="contact-attach-menu">
          {contactAttach.map((e) => (
            <Pressable key={`${e.appOrigin}.${e.opId}`} onPress={() => runContactAttach(e)} accessibilityRole="button" testID={`contact-attach-${e.opId}`}>
              <Text style={styles.suggestHint}>{t(e.label)}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {/* no connection point: the composer says the message waits (the host's relay-question predicate; web parity) */}
      <View style={styles.composer}>
        {contactAttach.length ? (
          <Pressable onPress={() => setAttachOpen((v) => !v)} accessibilityRole="button" accessibilityLabel={t('circle.view.attach')} testID="contact-composer-attach">
            <Text style={styles.suggestHint}>+</Text>
          </Pressable>
        ) : null}
        <ThemedTextInput
          style={styles.input}
          autoCapitalize="none"
          value={input}
          onChangeText={setInput}
          placeholder={t('circle.contacts.composer', { name })}
          placeholderTextColor={theme.color.inkSoft}
          onSubmitEditing={onSend}
          testID="contact-thread-input"
        />
        <Pressable style={styles.send} onPress={onSend} accessibilityRole="button" testID="contact-thread-send">
          <Text style={styles.sendText}>{t('circle.contacts.send')}</Text>
        </Pressable>
      </View>
    </View>
  );
}

let _id = 0;
function mkId() { _id += 1; return `ctm-${_id}`; }

// #13 — human-readable text out of a remote-skill result ({ parts } | { text } | string).
function replyTextFromResult(res) {
  if (res == null) return '';
  if (typeof res === 'string') return res;
  if (typeof res.text === 'string') return res.text;
  const parts = Array.isArray(res.parts) ? res.parts : null;
  if (parts) {
    const text = parts.map((p) => (typeof p === 'string' ? p : p?.text ?? '')).filter(Boolean).join('\n');
    if (text) return text;
  }
  try { return JSON.stringify(res); } catch { return ''; }
}

const makeStyles = (theme, insets) => StyleSheet.create({
  wrap: { flex: 1, padding: 16, paddingTop: 16 + (insets?.top ?? 0), backgroundColor: theme.color.paper },
  // the frame's avatar sits top-right on every tab: the header row keeps its room, so the ⋯ is never under it
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 4, paddingRight: PERSONA_BUTTON_SIDE_CLEARANCE },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 4, rowGap: 2, marginBottom: 8 },
  floor: { fontSize: 12, color: theme.color.inkSoft, paddingHorizontal: 12, paddingVertical: 4 },
  nknAsk:        { marginHorizontal: 12, marginVertical: 6, padding: 10, borderRadius: 8, backgroundColor: theme.color.paper2 },
  nknAskText:    { fontSize: 14, color: theme.color.ink, marginBottom: 8 },
  nknAskRow:     { flexDirection: 'row', flexWrap: 'wrap' },
  nknAskBtn:     { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, backgroundColor: theme.color.accent, marginRight: 8, marginBottom: 6 },
  nknAskBtnText: { fontSize: 14, fontWeight: '600', color: theme.color.accentContrast },
  nknAskLink:    { fontSize: 14, color: theme.color.accent, marginTop: 6 },
  sealed: { fontSize: theme.type.meta, color: theme.color.inkSoft },
  sealNote: { fontSize: theme.type.small, color: theme.color.inkSoft, marginBottom: theme.space.sm, paddingHorizontal: theme.space.md },
  more: { paddingHorizontal: 8, paddingVertical: 2 },
  moreText: { fontSize: 22, lineHeight: 24, color: theme.color.ink },
  system: { fontSize: 12, color: theme.color.inkSoft, textAlign: 'center', paddingVertical: 4, fontStyle: 'italic' },
  back: { fontSize: 13, color: theme.color.inkSoft },
  titleTap: { flexShrink: 1 },
  title: { flexShrink: 1, fontFamily: theme.font.serif, fontSize: 18, fontWeight: '600', color: theme.color.ink },
  log: { flex: 1 },
  msg: { maxWidth: '82%' },
  msgUser: { alignSelf: 'flex-end' },
  msgBot: { alignSelf: 'flex-start' },
  bubble: { paddingVertical: 8, paddingHorizontal: 12, borderRadius: 14 },
  bubbleUser: { backgroundColor: theme.color.accent },
  bubbleBot: { backgroundColor: theme.color.white, borderWidth: 1, borderColor: theme.color.line },
  bubbleUserText: { color: theme.color.white, fontSize: 14, lineHeight: 20 },
  bubbleBotText: { color: theme.color.ink, fontSize: 14, lineHeight: 20 },
  fileImage: { width: 220, height: 160, borderRadius: 8, marginBottom: 6 },
  fileMeta:  { fontSize: 12, opacity: 0.8, marginBottom: 2 },
  fileSave:  { textDecorationLine: 'underline', opacity: 1 },   // the way to keep it, in the bubble's own colour
  replyRef:  { fontSize: 11, opacity: 0.7, marginBottom: 2 },
  sending: { fontSize: 12, color: theme.color.inkSoft, fontStyle: 'italic', paddingHorizontal: 4 },
  skills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  suggest: { borderTopWidth: 1, borderTopColor: theme.color.line, paddingVertical: 4 },
  suggestRow: { flexDirection: 'row', alignItems: 'baseline', gap: 8, paddingVertical: 6, paddingHorizontal: 12 },
  suggestCmd: { color: theme.color.ink, fontWeight: '600' },
  suggestHint: { color: theme.color.inkSoft, flexShrink: 1 },
  skill: { paddingVertical: 4, paddingHorizontal: 10, borderRadius: 12, borderWidth: 1, borderColor: theme.color.accent },
  skillText: { fontSize: 12, fontWeight: '600', color: theme.color.accent },
  error: { fontSize: 13, color: '#b3261e', paddingVertical: 6 },
  composer: { flexDirection: 'row', gap: 8, marginTop: 8 },
  input: { flex: 1, fontSize: 14, paddingVertical: 10, paddingHorizontal: 12, borderWidth: 1, borderColor: theme.color.line, borderRadius: theme.radius.md, color: theme.color.ink, backgroundColor: theme.color.white },
  send: { paddingVertical: 10, paddingHorizontal: 16, borderRadius: theme.radius.md, backgroundColor: theme.color.accent, justifyContent: 'center' },
  sendText: { fontSize: 14, fontWeight: '600', color: theme.color.white },
});
