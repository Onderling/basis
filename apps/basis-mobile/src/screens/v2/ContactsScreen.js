/**
 * basis-mobile v2 — Contacten roster (feedback-extension, mobile parity).
 *
 * RN mirror of web's `renderContactsRoster`. Reads the app-owned PeerGraph (`bundle.peerGraph`) via the SHARED
 * `listContacts`. Its ONE add button reads what is pasted or scanned through the scan router (the Contacts add field)
 * and hands it on routed: the host adds the card, joins the invite, or asks before it adds a bot.
 * The roster + the conversation logic are shared web≡mobile; only this RN shell
 * (and the thread screen) is platform code.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, Pressable, ScrollView, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { t } from '../../core/localisation.js';
import { useTheme } from './themeContext.js';
import { FAB_CLEARANCE } from './fab.js';
import FaceView from './FaceView.js';
import { splitShownHidden, loadContactRoster, sealedContactNameStore } from '../../../../basis/src/v2/contactsSource.js';
import { FEEDBACK_CARD } from '../../core/feedbackCard.js';
// Circles and Contacts are one kind of list: one row, one header, one name filter (web parity: web/v2/listRow.js)
import { contactRowView, filterByName } from '../../../../basis/src/v2/listRows.js';
import { ListRow, ListHeader, LIST_FACE_SIZE } from './ListRow.js';
import { routeScan, scanSayKey } from '../../../../basis/src/v2/scanRoute.js';   // the one router: the pasted text says what it is
import QrScannerModal from '../../rn/QrScannerModal.js';
import { DEFAULT_PERSONA } from '../../../../basis/src/v2/contactPersona.js';
import { onContactAdded } from '../../../../basis/src/v2/contactLens.js';   // an add through the sheet: this list reads again
import { withHelpContact } from '../../../../basis/src/v2/helpContact.js';
// first messages from people not chosen: the requests section and its three acts, shared with web
import { acceptMessageRequest, ignoreMessageRequest, blockFromRequest, messageRequestRows } from '../../../../basis/src/v2/messageRequestAccept.js';
// L125 — the add sheet: what the new contact sees of you, asked before the card is added (web parity)
import { useContactLensSheet } from '../../../../basis/src/rn/ContactLensSheet.js';
import { nameShown } from '../../../../basis/src/v2/personLabel.js';   // never the key on screen
import { contactPointAdopter, cardPointTaker } from './RelayQuestionModal.js';
import Btn from './Btn.js';
// questions circle members put to me about what I offer: the rows and the answer, shared with web
import { loadOfferingAskRows, answerOfferingAsk } from '../../../../basis/src/v2/offeringAskList.js';
import ThemedTextInput from './ThemedTextInput.js';   // every text input's colours come from the theme (lint-themed-inputs)

// `unread` — per contact `{unread, lastTs}` from the shared `buildContactUnread` (the launcher computes it, web parity).
export default function ContactsScreen({ bundle, onOpen, unread = {}, resolvePictureFor = null,
  // ONE add button (Frits 2026-11-20): what is pasted or scanned goes through the router as the Contacts add field and is
  // handed here routed (`{kind, payload}`): the host's painters add the card, join the invite, or ask before a bot
  onRouted = null,
  // the people this device blocks, and the one place a block is undone (web: contactsRoster.js); absent = no door
  onBlocked = null,
  // the help circle is on this device: Contacten shows the help bot as one synthetic row (shared `withHelpContact`)
  helpAvailable = false,
  // the contacts of the selves ticked in the header (shared `contactsInSet`); absent = all
  keep = null,
  // a circle's name as the launcher shows it: the questions section names the circle a question was asked in
  circleNameOf = null }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();   // clear the status bar, as the launcher does
  const styles = useMemo(() => makeStyles(theme, insets), [theme, insets]);
  const peerGraph = bundle?.peerGraph ?? null;
  const callSkill = bundle?.callSkill ?? null;
  const [contacts, setContacts] = useState([]);
  const [requests, setRequests] = useState([]);
  const [ignoredOpen, setIgnoredOpen] = useState(false);
  const [questions, setQuestions] = useState([]);
  const [answering, setAnswering] = useState(null);   // the question whose answer field is open
  const [answerText, setAnswerText] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [addText, setAddText] = useState('');
  const [error, setError] = useState(false);
  // a device with no relay of its own adopts the point a scanned card brings (said once)
  const contactAdopter = useMemo(() => contactPointAdopter(bundle?.agent ?? null), [bundle]);
  const takeCardPoint = useMemo(() => cardPointTaker(bundle), [bundle]);   // the add sheet: her own tap on a left-out local point
  const lens = useContactLensSheet({
    callSkill, pairCircleIdOf: bundle?.pairRoster?.pairCircleIdFor, shareRelease: bundle?.shareCircleRelease, adoptPoint: contactAdopter, cardPointOf: bundle?.agent?.cardPointFor, checkPoint: bundle?.agent?.cardPointAnswers, takeUpPoint: takeCardPoint, t, theme,
  });
  // Hidden contacts (L106, web parity with contactsRoster.js) fold away at the bottom: the row stays, out of
  // sight, until they write again or the person shows them. A list of only hidden contacts is not empty.
  const [foldOpen, setFoldOpen] = useState(false);
  // the name typed in the header's filter: part of a name, case and accents ignored (shared `filterByName`)
  const [nameQuery, setNameQuery] = useState('');
  const { shown, hidden } = useMemo(() => splitShownHidden(contacts), [contacts]);
  // What each row last read HERE — the rename marker's left-hand side. The launcher owns the same store;
  // this screen is the other door onto the same list, so it reads through the same one.
  const contactNames = useMemo(() => sealedContactNameStore(AsyncStorage), []);   // sealed; a read before the key waits

  // S1 #2 — the unified directory: PeerGraph bots/peers merged with the pinboard
  // ContactBook (people the user added, with trust/tags). Same shared helpers as web.
  const reload = useCallback(async () => {
    // The one Contacten read (web parity): the graph less aliases and my own addresses, the book, merged, and every
    // contact with a pair roster here named by what they said on it.
    try { const all = await loadContactRoster({ peerGraph, agent: bundle?.agent ?? null, callSkill, names: contactNames, feedbackCard: FEEDBACK_CARD }); const kept = typeof keep === 'function' ? keep(all) : all; setContacts(withHelpContact(kept, { t, available: helpAvailable })); }
    catch { setContacts([]); }
    try { setRequests(messageRequestRows((await callSkill?.('pinboard', 'listMessageRequests', {}))?.requests ?? [])); } catch { setRequests([]); }
    // questions circle members put to me about what I offer (the shared rows; never throws)
    setQuestions(callSkill ? await loadOfferingAskRows({ callSkill, circleNameOf }) : []);
  }, [peerGraph, callSkill, contactNames, helpAvailable, circleNameOf]);

  // the three acts on a request (shared with web), then the screen reads again
  const onAccept = useCallback(async (from) => { await acceptMessageRequest({ callSkill, channel: bundle?.contactChannel, from }).catch(() => null); reload(); }, [callSkill, bundle, reload]);
  const onIgnore = useCallback(async (from) => { await ignoreMessageRequest({ callSkill, from }).catch(() => null); reload(); }, [callSkill, reload]);
  const onBlock = useCallback(async (from, name) => { await blockFromRequest({ callSkill, from, name }).catch(() => null); reload(); }, [callSkill, reload]);

  // Load on mount + whenever the graph changes (a bot added/discovered/removed).
  useEffect(() => {
    reload();
    if (!peerGraph || typeof peerGraph.on !== 'function') return undefined;
    const h = () => { reload(); };
    for (const ev of ['added', 'removed', 'reachable', 'unreachable', 'cleared']) peerGraph.on(ev, h);
    return () => { for (const ev of ['added', 'removed', 'reachable', 'unreachable', 'cleared']) peerGraph.off?.(ev, h); };
  }, [peerGraph, reload]);

  // A contact added through the sheet (this screen's add field routes to the launcher's painter; a link; a scan): the
  // add runs outside this list, so it listens and reads the book again (the shared `onContactAdded`; web parity).
  useEffect(() => onContactAdded(() => { reload(); }), [reload]);

  const [scanOpen, setScanOpen] = useState(false);
  const submitAdd = useCallback(() => {
    const input = addText.trim();
    if (!input) return;
    setError(false);
    const r = routeScan(input, { for: 'contacts-add' });
    const say = scanSayKey(r);
    if (say) { setError(say); return; }   // unreadable, or a code for somewhere else: said, the text stays
    setAddText(''); setAddOpen(false);
    onRouted?.({ kind: r.kind, payload: r.payload });
  }, [addText, onRouted]);

  // THE SHARED ROW (Circles and Contacts are one kind of list, web parity): the face or this person's own first
  // letter (a bot keeps its glyph: it is not a person and has no face), the name they say (never the key), the line
  // (`contactRowMeta`), what is NEW here (2026-09-21). The whole row opens the thread, as a circle's row opens the circle.
  const rowFor = (c, isHidden = false) => {
    const row = contactRowView(c, { unread }, t);
    return (
      <ListRow
        key={c.contactId}
        row={row}
        face={<FaceView row={c} size={LIST_FACE_SIZE} fallbackGlyph={c.isBot ? '🤖' : null} resolvePicture={typeof resolvePictureFor === 'function' && !c.synthetic ? resolvePictureFor(c) : null} />}
        unreadLabel={t('circle.contacts.unread', { count: row.unread })}
        unreadTestID={`contact-unread-${c.contactId}`}
        style={[styles.row, !c.reachable && styles.rowOffline, isHidden && styles.rowHidden]}
        onPress={() => onOpen?.(c)}
        testID={`contact-row-${c.contactId}`}
        // two contacts, one name (web parity): every row of the set says which one it is
        nameExtra={c.lookalike ? <Text style={styles.lookalike} accessibilityLabel={t('circle.contacts.lookalike_hint')}>{`  ${c.lookalike}`}</Text> : null}
        // …and one who renamed themselves says what they were, until the thread is opened
        belowName={c.wasName ? <Text style={styles.wasName}>{t('circle.contacts.was_named', { name: c.wasName })}</Text> : null}
      />
    );
  };
  // THE NAME FILTER (shared `filterByName`, the name the row shows): the shown rows and the hidden fold alike
  const shownNamed = filterByName(shown, nameQuery, (c) => nameShown(c, t));
  const hiddenNamed = filterByName(hidden, nameQuery, (c) => nameShown(c, t));
  const noneNamed = Boolean(nameQuery.trim()) && contacts.length > 0 && shownNamed.length + hiddenNamed.length === 0;

  // THE REQUESTS (web: contactsRoster.js): at the top, only when there is one; the name the card SAYS (unverified)
  const requestRow = (r, ignored) => (
    <View key={`req-${r.from}`} style={styles.reqRow} testID={`request-${r.from}`}>
      <Text style={styles.reqName}>{r.name ? t(r.label, { name: r.name }) : t(r.label)}</Text>
      {r.firstLine ? <Text style={styles.reqLine} numberOfLines={2}>{r.firstLine}</Text> : null}
      {/* what the held messages could not keep (the text cut, a file left off): one plain line each (web: contactsRoster) */}
      {(r.notes ?? []).map((key) => <Text key={key} style={styles.reqLine} testID={`request-note-${r.from}`}>{t(key)}</Text>)}
      <View style={styles.reqActs}>
        <Pressable style={styles.reqAct} onPress={() => onAccept(r.from)} accessibilityRole="button" testID={`request-accept-${r.from}`}>
          <Text style={styles.reqActText}>{t('circle.contacts.requests.accept')}</Text>
        </Pressable>
        {ignored ? null : (
          <Pressable style={styles.reqAct} onPress={() => onIgnore(r.from)} accessibilityRole="button" testID={`request-ignore-${r.from}`}>
            <Text style={styles.reqActText}>{t('circle.contacts.requests.ignore')}</Text>
          </Pressable>
        )}
        <Pressable style={[styles.reqAct, styles.reqActDanger]} onPress={() => onBlock(r.from, r.name)} accessibilityRole="button" testID={`request-block-${r.from}`}>
          <Text style={[styles.reqActText, styles.reqActDangerText]}>{t('circle.contacts.requests.block')}</Text>
        </Pressable>
      </View>
    </View>
  );
  // QUESTIONS ABOUT WHAT YOU OFFER (web: contactsRoster.js), under the requests and only when there is one
  const onQuestion = useCallback(async (id, verdict, text = '') => {
    await answerOfferingAsk({ callSkill, id, verdict, text });
    setAnswering(null); setAnswerText('');
    reload();
  }, [callSkill, reload]);
  const questionRow = (q) => (
    <View key={`question-${q.id}`} style={styles.reqRow} testID={`question-${q.id}`}>
      <Text style={styles.reqName}>{t(q.label, { name: q.name ?? '', circle: q.circle ?? '' })}</Text>
      <Text style={styles.reqLine}>{t('circle.contacts.questions.about', { offering: q.offering })}</Text>
      {q.text ? <Text style={styles.reqLine}>{q.text}</Text> : null}
      {q.stateLabel ? <Text style={styles.reqLine} testID={`question-state-${q.id}`}>{t(q.stateLabel)}</Text> : null}
      {q.answer ? <Text style={styles.reqLine}>{t('circle.contacts.questions.your_answer', { answer: q.answer })}</Text> : null}
      {q.noteLabel ? <Text style={styles.reqLine} testID={`question-note-${q.id}`}>{t(q.noteLabel)}</Text> : null}
      {q.acts.length ? (
        <View style={styles.reqActs}>
          {q.acts.map((act) => (
            <Btn key={act} variant="quiet" label={t(`circle.contacts.questions.${act}`)} testID={`question-${act}-${q.id}`}
              onPress={() => (act === 'answer' ? (setAnswering(q.id), setAnswerText('')) : onQuestion(q.id, act))} />
          ))}
        </View>
      ) : null}
      {answering === q.id ? (
        <View style={styles.addRow}>
          <ThemedTextInput
            style={styles.addInput}
            value={answerText}
            onChangeText={setAnswerText}
            placeholder={t('circle.contacts.questions.answer_hint')}
            placeholderTextColor={theme.color.inkSoft}
            onSubmitEditing={() => { if (answerText.trim()) onQuestion(q.id, 'answer', answerText.trim()); }}
            testID={`question-answer-input-${q.id}`}
          />
          <Btn variant="primary" label={t('circle.contacts.questions.answer_done')} testID={`question-answer-done-${q.id}`}
            onPress={() => { if (answerText.trim()) onQuestion(q.id, 'answer', answerText.trim()); }} />
        </View>
      ) : null}
    </View>
  );
  const questionsSection = questions.length ? (
    <View style={styles.requests} testID="contacts-questions">
      <Text style={styles.reqTitle}>{t('circle.contacts.questions.title')}</Text>
      {questions.map(questionRow)}
    </View>
  ) : null;

  const openRequests = requests.filter((r) => !r.ignored);
  const ignoredRequests = requests.filter((r) => r.ignored);
  const requestsSection = requests.length ? (
    <View style={styles.requests} testID="contacts-requests">
      <Text style={styles.reqTitle}>{t('circle.contacts.requests.title')}</Text>
      {openRequests.map((r) => requestRow(r, false))}
      {ignoredRequests.length ? (
        <Pressable style={styles.fold} onPress={() => setIgnoredOpen((v) => !v)} accessibilityRole="button" accessibilityState={{ expanded: ignoredOpen }} testID="contacts-requests-ignored">
          <Text style={styles.foldText}>{t('circle.contacts.requests.ignored_fold', { n: ignoredRequests.length })}</Text>
        </Pressable>
      ) : null}
      {ignoredOpen ? ignoredRequests.map((r) => requestRow(r, true)) : null}
    </View>
  ) : null;

  // at the foot of Contacten: the blocked list (someone blocked is not a contact, so an empty roster has it too)
  const blockedDoor = typeof onBlocked === 'function' ? (
    <Pressable style={styles.blockedDoor} onPress={onBlocked} accessibilityRole="button" testID="contacts-blocked">
      <Text style={styles.blockedText}>{t('circle.contacts.blocked')}</Text>
      <Text style={styles.blockedArrow}>→</Text>
    </Pressable>
  ) : null;

  return (
    <View style={styles.wrap} testID="contacts-screen">
      {lens.sheet}
      {/* THE HEADER, the same as Circles' (one row, one header): the title, the add button, the name filter. ONE way
          in: a card, an invite or a bot's address — pasted or scanned, the text says which */}
      <ListHeader
        title={t('circle.contacts.title')}
        actions={[{ label: t('circle.contacts.add'), testID: 'contacts-add', onPress: () => setAddOpen((v) => !v) }]}
        filterHint={contacts.length ? t('circle.contacts.filter_hint') : null}
        query={nameQuery}
        onQuery={setNameQuery}
        filterTestID="contacts-filter"
      />

      {addOpen && (
        <View style={styles.addRow}>
          <ThemedTextInput
            style={styles.addInput}
            value={addText}
            onChangeText={setAddText}
            placeholder={t('circle.contacts.add_prompt')}
            placeholderTextColor={theme.color.inkSoft}
            autoCapitalize="none"
            autoCorrect={false}
            onSubmitEditing={submitAdd}
            testID="contacts-add-input"
          />
          <Pressable style={styles.addSubmit} onPress={submitAdd} accessibilityRole="button" testID="contacts-add-submit">
            <Text style={styles.addSubmitText}>{t('circle.contacts.send')}</Text>
          </Pressable>
          <Pressable style={styles.addSubmit} onPress={() => setScanOpen(true)} accessibilityRole="button" testID="contacts-add-scan">
            <Text style={styles.addSubmitText}>{t('circle.profile.scan')}</Text>
          </Pressable>
        </View>
      )}
      {/* the scanner opened FOR this field: a card, an invite or a bot; anything else is said there */}
      <QrScannerModal visible={scanOpen} onClose={() => setScanOpen(false)} forKind="contacts-add" t={t}
        onResult={(res) => { setAddOpen(false); onRouted?.(res); }} />
      {error && <Text style={styles.error}>{t(typeof error === 'string' ? error : 'circle.contacts.add_failed')}</Text>}
      {requestsSection}
      {questionsSection}

      {contacts.length === 0 ? (
        <>
          <Text style={styles.empty}>{t('circle.contacts.empty')}</Text>
          {blockedDoor}
        </>
      ) : (
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: FAB_CLEARANCE }}>
          {noneNamed ? <Text style={styles.empty} testID="contacts-filter-none">{t('circle.contacts.filter_none', { query: nameQuery.trim() })}</Text> : null}
          {shownNamed.map((c) => rowFor(c))}
          {hiddenNamed.length > 0 ? (
            <Pressable style={styles.fold} onPress={() => setFoldOpen((v) => !v)} accessibilityRole="button" accessibilityState={{ expanded: foldOpen }} testID="contacts-hidden-fold">
              <Text style={styles.foldText}>{t('circle.contacts.hidden_fold', { count: hiddenNamed.length })}</Text>
            </Pressable>
          ) : null}
          {foldOpen ? hiddenNamed.map((c) => rowFor(c, true)) : null}
          {blockedDoor}
        </ScrollView>
      )}
    </View>
  );
}

const makeStyles = (theme, insets) => StyleSheet.create({
  requests: { paddingHorizontal: 16, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: theme.color.line },
  reqTitle: { fontSize: 13, fontWeight: '600', color: theme.color.inkSoft, paddingVertical: 8, textTransform: 'uppercase' },
  reqRow: { paddingVertical: 10 },
  reqName: { fontSize: 15, color: theme.color.ink },
  reqLine: { fontSize: 14, color: theme.color.inkSoft, marginTop: 2 },
  reqActs: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 8 },
  reqAct: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: 14, borderWidth: 1, borderColor: theme.color.line, marginRight: 8, marginBottom: 4 },
  reqActText: { fontSize: 14, color: theme.color.ink },
  reqActDanger: { borderColor: theme.color.danger ?? theme.color.line },
  reqActDangerText: { color: theme.color.danger ?? theme.color.ink },
  blockedDoor: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 14, paddingHorizontal: 16, borderTopWidth: 1, borderTopColor: theme.color.line },
  blockedText: { fontSize: 15, color: theme.color.ink },
  blockedArrow: { fontSize: 15, color: theme.color.inkSoft },
  wrap: { flex: 1, padding: 16, paddingTop: 16 + (insets?.top ?? 0), backgroundColor: theme.color.paper },
  addRow: { flexDirection: 'row', gap: 8, marginBottom: 10 },
  addInput: { flex: 1, fontSize: 14, paddingVertical: 10, paddingHorizontal: 12, borderWidth: 1, borderColor: theme.color.line, borderRadius: theme.radius.md, color: theme.color.ink, backgroundColor: theme.color.white },
  addSubmit: { paddingVertical: 10, paddingHorizontal: 16, borderRadius: theme.radius.md, backgroundColor: theme.color.accent, justifyContent: 'center' },
  addSubmitText: { fontSize: 14, fontWeight: '600', color: theme.color.white },
  error: { fontSize: 13, color: '#b3261e', marginBottom: 8 },
  empty: { fontSize: 14, color: theme.color.inkSoft, paddingVertical: 12 },
  row: { marginBottom: 8 },
  rowOffline: { opacity: 0.6 },
  rowHidden: { opacity: 0.5 },
  fold: { paddingVertical: 10, alignItems: 'center' },
  foldText: { fontSize: 13, color: theme.color.inkSoft, textDecorationLine: 'underline' },
  lookalike: { fontSize: 12, fontWeight: '400', color: theme.color.inkSoft },
  wasName: { fontSize: 12, fontStyle: 'italic', color: theme.color.inkSoft },
});
