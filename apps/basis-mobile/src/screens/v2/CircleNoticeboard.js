/**
 * basis-mobile v2 — circle noticeboard / noticeboard (RN, S1 #1 parity).
 *
 * RN mirror of web's `circleNoticeboard.js`: the circle noticeboard inside a
 * circle's NOTICEBOARD tab — an ask/offer/lend composer and the open-post list with
 * per-row actions. Self-contained: loads `listOpen` and dispatches `postRequest`/
 * `respondToItem`/`cancelRequest`/`markReturned` via the injected
 * `callSkill` (the same already-wired pinboard ops). Shows the shared circle's posts
 * (one pinboard agent today); per-circle scoping arrives with the pod foundation.
 */
import { sendOfferingAsk } from '../../../../basis/src/v2/offeringAskForm.js';   // Ask under a match
import Btn from './Btn.js';
import ItemDeliveryLine from '../../rn/ItemDeliveryLine.js';
import { useItemDeliveryOf } from '../../core/itemDelivery.js';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, Pressable, StyleSheet, Image, Modal } from 'react-native';
import { t } from '../../core/localisation.js';
import { useTheme } from './themeContext.js';
import { pickAndEncodeImage } from '../../v2/attachmentPicker.js';
import { FAN_FILE_MAX_BYTES } from '../../../../basis/src/v2/circleMediaFan.js';
// embeds[] — cross-object reference chips ("See also"), shared with web.
import { embedChipsOf, embedTypeLabelKey, shortRef, screenForEmbedType } from '../../../../basis/src/v2/embedChips.js';
import { enrichEmbedsWithTitles } from '../../../../basis/src/v2/embedResolve.js';
import { isNoticeboardPost, responderChoices, NOTICEBOARD_REFRESH_EVENTS, sendKeepingWords } from '../../../../basis/src/v2/circlePinboardScope.js';
import { NOTICEBOARD_INTENTS, noticeboardIntentOf } from '@onderling/item-types';
import { memberLabelFor } from '../../../../basis/src/v2/circleStream.js';
import { replyToPost } from '../../../../basis/src/v2/replyToPost.js';
import { askMatchChoices, askMatchThreadId, createAskMatchSkips, asyncStorageAskMatchSkipsIo } from '../../../../basis/src/v2/askMatches.js';
import AsyncStorage from '@react-native-async-storage/async-storage';
import CircleOfferingMatchesScreen from './CircleOfferingMatchesScreen.js';
import { annotateResonantPosts, judgeDropSilentlyOf } from '../../../../basis/src/core/handlers/driverMatchNotify.js';
import { matchModesOf, setMatchMode } from '../../../../basis/src/v2/matchSteering.js';
import { notForMeChoices, sayNotForMe } from '../../../../basis/src/v2/matchDeclines.js';   // "not for me" under a match
import { matchDeclines } from '../../core/matchDeclinesStore.js';   // the persona's "use for matching" choice per driver in a circle
import { getCirclePodFetch } from '../../core/circlePods.js';
// Sealed media (2026-07-11): Uint8Array → base64 data-URL for the full-image viewer (reuse the
// RN media-card helper — no second encoder).
import { viewCircleFile, forgetPostFiles } from '../../../../basis/src/v2/circleFileView.js';
import { attachRefusal } from '../../../../basis/src/v2/attachmentEncoder.js';
import { labelChips, toggleLabel, postLabelArgs } from '../../../../basis/src/v2/labelProposal.js';   // the chips under the text: proposed labels, off until tapped
import ThemedTextInput from './ThemedTextInput.js';   // every text input's colours come from the theme (lint-themed-inputs)

const INTENTS = NOTICEBOARD_INTENTS;

// `media` — THIS circle's sealed-media composition (or null for a p0/p1 circle). Threaded from
// CircleLauncherScreen (web parity `circleMedia`): gates the 📎 attach affordance (sealed-only —
// hidden when null) and opens sealed full images through the per-circle gateway on tap.
// The matches I skipped under my own asks — this device only (AsyncStorage), never the circle (web parity).
const askMatchSkips = createAskMatchSkips(asyncStorageAskMatchSkipsIo(AsyncStorage));

export default function CircleNoticeboard({ circleId = null, selfProfileId = 'default', callSkill, onRefusal = null, onPinboardEvent, refreshKey = 0, onEmbedOpen, media = null, onReportPost = null, onPeerMuted = null, contactChannel = null, notePeer = null, identityOf = null, onReplied = null, onOpenContact = null,
  // `offeringAsks.ask`: Ask under a match sends that member a question (absent: it opens the thread)
  askOffering = null,
  // Who posted, through the reveal ladder — the roster + the viewer + the circle's reveal policy, the
  // same three the conversation and the screen-mode noticeboard block are stamped with. Absent (roster
  // still loading) → no byline rather than a wire address.
  members = null, viewerId = null, revealPolicy = 'pairwise',
  // a circle an admin removed this person from: this note (and the close) stand where the composer would
  readOnlyNote = null, onCloseRemoved = null }) {
  const deliveryOf = useItemDeliveryOf(circleId);
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const [posts, setPosts] = useState([]);
  const [intent, setIntent] = useState('ask');
  const [text, setText] = useState('');
  const [labelsOn, setLabelsOn] = useState([]);   // the proposed labels the person tapped on
  const [notForMeOpen, setNotForMeOpen] = useState(null);   // the matched post whose "not for me" answers are open
  const [quietOffer, setQuietOffer] = useState(null);       // {driverKey, label, word} after a few on one label
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [errorVars, setErrorVars] = useState({});
  const [myWebid, setMyWebid] = useState(null);
  const [replyingTo, setReplyingTo] = useState(null);
  const [replyText, setReplyText] = useState('');
  const [dueText, setDueText] = useState('');   // S3 #4 — lend return-by date (YYYY-MM-DD)
  const [assigningTo, setAssigningTo] = useState(null);   // S3 #4 — lender assigns a borrower
  const [assignText, setAssignText] = useState('');
  const [attachment, setAttachment] = useState(null);   // S5 — pending image attachment
  const [viewing, setViewing] = useState(null);         // S5 — { uri, pending, note } full-image viewer

  // embeds[] — resolve each post's embed refs to live titles (best-effort), then
  // re-set so the "See also" chips upgrade from a ref to the real title.
  const enrichEmbeds = useCallback(async (posts) => {
    try {
      const out = await Promise.all(posts.map(async (p) => {
        if (!Array.isArray(p.embeds) || !p.embeds.length) return p;
        const enriched = await enrichEmbedsWithTitles({ callSkill, embeds: p.embeds, fetchImpl: getCirclePodFetch() || undefined });
        return enriched.some((e) => e && e.title) ? { ...p, embeds: enriched } : p;
      }));
      setPosts(out);
    } catch { /* best-effort */ }
  }, [callSkill]);

  const reload = useCallback(async () => {
    if (typeof callSkill !== 'function') return;
    let who = myWebid;
    if (who == null) { try { const r = await callSkill('pinboard', 'whoAmI', {}); who = r?.webid ?? r?.webId ?? ''; } catch { who = ''; } setMyWebid(who); }
    try {
      const res = await callSkill('pinboard', 'listOpenRequests', {});
      // Keep only real asks/offers — listOpen (no intent) also returns system items
      // (rules / membership) which aren't noticeboard posts.
      const items = (Array.isArray(res?.items) ? res.items : []).filter(isNoticeboardPost);
      // who "me" is HERE: the circle's self (the launcher's per-circle viewer — a persona's circle is the persona's)
      const meHere = viewerId ?? (who || null);
      const skippedMatches = await askMatchSkips.list();
      const mapped = items.map((it) => ({
        // The INTENT, not the item type — a canonical post's type is 'post', which printed the raw
        // locale key as its badge on both shells (web≡mobile with circleApp's projection).
        id: it.id, text: it.text ?? it.label ?? '',
        type: noticeboardIntentOf(it),   // the shared canonical→badge translator (web ≡ mobile)
        postType: it.postType ?? it.type ?? null,   // the stored type: what the matcher reads (postSide)
        addedBy: it.addedBy, mine: !!(meHere && it.addedBy === meHere),
        // the people who answered my request, each an Accept (the shared projection — web ≡ mobile)
        responders: responderChoices(it, { viewerId: meHere, members: members ?? [], policy: revealPolicy }),
        // who here offers what I asked — on my own open ask only, from what they released (the shared projection)
        matches: askMatchChoices(it, { viewerId: meHere, members: members ?? [], policy: revealPolicy, skipped: skippedMatches }),
        addedByLabel: memberLabelFor(it.addedBy, { members: members ?? [], viewerId, policy: revealPolicy }),
        // S5 — inline-image metadata (thumbnail travels; full bytes on demand).
        attachments: Array.isArray(it.attachments) ? it.attachments
          : (Array.isArray(it.source?.attachments) ? it.source.attachments : []),
        // embeds[] — cross-object references (a post → a task / event / post).
        embeds: Array.isArray(it.embeds) ? it.embeds
          : (Array.isArray(it.source?.embeds) ? it.source.embeds : []),
        // Drivers #5 — carry the matching signal for the render-time driver match.
        driverSignature: it.driverSignature ?? it.source?.driverSignature ?? null,
        skillTags: Array.isArray(it.source?.skillTags) ? it.source.skillTags : (Array.isArray(it.skillTags) ? it.skillTags : []),
        requiredSkills: Array.isArray(it.requiredSkills) ? it.requiredSkills : [],
      }));
      // Drivers #5 (b) — flag posts that resonate with my private drivers (on-device); the existing
      // "respond" chip on a flagged post IS the anonymous reach-out. Best-effort.
      let annotated = mapped;
      try {
        annotated = await annotateResonantPosts({
          posts: mapped,
          // the drivers of the self this device is in this circle (a persona's circle is the persona's)
          getDrivers: async () => (await callSkill('agents', 'getProfileDrivers', { id: selfProfileId }))?.drivers ?? {},
          // a driver that self switched off for matching in this circle is not compared
          getMatchModes: () => matchModesOf({ callSkill, personaId: selfProfileId, circleId }),
          // a post or a label I said "not for me" to is not shown as a match again
          getDeclines: () => matchDeclines.read(),
          // a model's unusable answer about a post is said under it, unless the person chose silence
          dropSilently: judgeDropSilentlyOf(callSkill),
          t,
        });
      } catch { /* resonance is a nicety; never block the board */ }
      setPosts(annotated);
      // embeds[] — progressively resolve each ref to a live title, then re-set
      // to upgrade the "See also" chips (ref → real title). Best-effort. Pass the
      // ANNOTATED posts so the resonance flag survives the embed re-set.
      enrichEmbeds(annotated);
    } catch { setPosts([]); }
  }, [callSkill, myWebid, enrichEmbeds, members, viewerId, revealPolicy]);

  useEffect(() => { reload(); }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  // Refresh when a post changed under the open board (requested attachment bytes arrived, an answer was recorded).
  useEffect(() => {
    if (typeof onPinboardEvent !== 'function') return undefined;
    const offs = NOTICEBOARD_REFRESH_EVENTS.map((ev) => onPinboardEvent(ev, () => { reload(); }));
    return () => { for (const off of offs) { try { off?.(); } catch { /* */ } } };
  }, [onPinboardEvent, reload]);

  // a tap on the open tab re-reads the board (web parity)
  useEffect(() => { if (refreshKey) reload(); }, [refreshKey]);   // eslint-disable-line react-hooks/exhaustive-deps

  // S5 — pick + encode an image into the inbound-attachment shape, held pending.
  const attachImage = useCallback(async () => {
    try {
      // encoded for the circle's file cap: every member gets a copy (the fan bucket refuses more)
      const att = await pickAndEncodeImage({ maxBytes: FAN_FILE_MAX_BYTES });
      if (att) setAttachment(att);
    } catch (err) {
      // the same words as web: a type outside the one list names what is allowed (attachRefusal)
      const refusal = attachRefusal(err);
      setError(refusal.key); setErrorVars(refusal.vars);
    }
  }, []);

  const submitPost = useCallback(async () => {
    const body = text.trim();
    if ((!body && !attachment) || typeof callSkill !== 'function') return;
    const dueAt = intent === 'lend' && dueText ? Date.parse(dueText) : undefined;
    const pending = attachment;
    setError(false); setErrorVars({}); setBusy(true);
    // the words stay in the field until the post lands (the rule both shells follow); a refusal leaves them, and says why
    const { landed, failureKey } = await sendKeepingWords(() => callSkill('pinboard', 'postRequest', {
      intent, text: body,
      ...(Number.isFinite(dueAt) ? { dueAt } : {}),
      ...postLabelArgs({ text: body, on: labelsOn }),   // the labels switched on and their category
      ...(pending ? { attachments: [pending] } : {}),
    }));
    if (landed) { setText(''); setDueText(''); setAttachment(null); setLabelsOn([]); }
    else setError(failureKey);
    setBusy(false);
    reload();
  }, [text, intent, dueText, attachment, labelsOn, callSkill, reload]);

  // A tap on a circle file (`viewCircleFile`, the one decision web and phone call): it opens when this device holds the
  // bytes; else the sealed thumbnail shows, marked waiting, the poster is asked, and the picture replaces it when it comes.
  const viewAttachment = useCallback(async (post, att) => {
    await viewCircleFile({ media, att, post, circleId, callSkill, show: (uri, { pending, note }) => setViewing({ uri, pending, note: note ?? null }) });
  }, [media, circleId, callSkill]);

  // a tap the circle refused (its capability set, asked at the waist: L1042) is told by the launcher, as a typed line's
  const told = (r) => { if (r?.refusal?.layer === 'availability') onRefusal?.(r.refusal); return r; };
  const runAction = useCallback(async (action, post, responder = null) => {
    try {
      if (action === 'respond') { setReplyingTo(post.id); setReplyText(''); return; }
      if (action === 'assign') { setAssigningTo(post.id); setAssignText(''); return; }
      // a person's tap names its door, so the circle is asked at the waist (L1042); a refusal is told as a typed line's
      if (action === 'cancel') {
        const done = told(await callSkill('pinboard', 'cancelRequest', { requestId: post.id }, { door: 'tap' }));
        // its files go from this device only (forgetPostFiles, decisions 2026-12-23)
        await forgetPostFiles({ media, post, result: done });
      }
      // a post report is a signed governance report (to the circle's admins only) — the one report door
      else if (action === 'report') { if (typeof onReportPost === 'function') onReportPost(post); }
      else if (action === 'markReturned') told(await callSkill('pinboard', 'markReturned', { requestId: post.id }, { door: 'tap' }));
      else if (action === 'accept' && responder) told(await callSkill('pinboard', 'acceptResponder', { requestId: post.id, responderWebid: responder }, { door: 'tap' }));
      else if (action === 'mute' && post.addedBy) {
        // BLOCK the person — both halves, one act (web parity). Keyed on the webid, which is what
        // makes it a block of a PERSON rather than of one address.
        await callSkill('basis', 'mute', { peer: post.addedBy, ...(post.addedByLabel ? { label: post.addedByLabel } : {}) });
        try { onPeerMuted?.(); } catch { /* the chat hide-set refresh is best-effort */ }
      }
    } catch { /* reload reflects the real state */ }
    reload();
  }, [callSkill, reload, onPeerMuted, media]);

  // Ask: the contact thread with the person who offers it (nothing is sent until I write). Skip: hidden on this device.
  const askMatch = useCallback((post, webid) => {
    const choice = (post.matches ?? []).find((m) => m.webid === webid);
    const contactId = askMatchThreadId(choice, { identityOf, persona: selfProfileId });
    if (contactId) { try { onOpenContact?.({ contactId, peerAddr: choice.address, name: choice.label }); } catch { /* opening is a courtesy */ } }
  }, [identityOf, onOpenContact, selfProfileId]);
  // "Not for me" under a match: this post only, or (with a word) no more matches on that label; after a few on one
  // label the shared function answers with the offer to show that driver's matches quietly here.
  const notForMe = useCallback(async (post, word = null) => {
    const modeOf = await matchModesOf({ callSkill, personaId: selfProfileId, circleId });
    const { offerQuiet } = await sayNotForMe({ declines: matchDeclines, post, word, modeOf });
    setNotForMeOpen(null);
    setQuietOffer(offerQuiet);
    reload();
  }, [callSkill, selfProfileId, circleId, reload]);
  const answerQuietOffer = useCallback(async (accept) => {
    const offer = quietOffer;
    setQuietOffer(null);
    if (accept && offer) await setMatchMode({ callSkill, personaId: selfProfileId, circleId, key: offer.driverKey, mode: 'quiet' });
  }, [quietOffer, callSkill, selfProfileId, circleId]);
  const skipMatch = useCallback(async (post, webid) => {
    await askMatchSkips.add(post.id, webid);
    reload();
  }, [reload]);

  const submitReply = useCallback(async (post) => {
    const body = replyText.trim();
    if (!body) { setReplyingTo(null); return; }
    // The reply starts a 1:1 conversation with the poster: persisted into their contact thread, and
    // the launcher opens that thread so the answer that comes back has a place to land (web parity).
    let r = null;
    try { r = told(await replyToPost({ callSkill, contactChannel, notePeer, identityOf, persona: selfProfileId, itemId: post.id, body })); } catch { /* */ }
    setReplyingTo(null); setReplyText('');
    reload();
    if (r?.ok && r.toPubKey) { try { onReplied?.(r); } catch { /* opening the thread is a courtesy */ } }
  }, [replyText, callSkill, contactChannel, notePeer, identityOf, onReplied, reload, selfProfileId]);

  const submitAssign = useCallback(async (post) => {
    const borrowerWebid = assignText.trim();
    if (!borrowerWebid) { setAssigningTo(null); return; }
    try { told(await callSkill('pinboard', 'assignLend', { itemId: post.id, borrowerWebid }, { door: 'tap' })); } catch { /* */ }
    setAssigningTo(null); setAssignText('');
    reload();
  }, [assignText, callSkill, reload]);

  return (
    <View style={styles.wrap} testID="circle-noticeboard">
      {readOnlyNote ? (
        <View testID="nb-read-only">
          <Text style={styles.readOnlyNote}>{readOnlyNote}</Text>
          {typeof onCloseRemoved === 'function' ? (
            <Btn variant="primary" testID="nb-close-removed" label={t('circle.membership.removed_close')} onPress={onCloseRemoved} />
          ) : null}
        </View>
      ) : (<>
      <View style={styles.intents}>
        {INTENTS.map((it) => (
          <Pressable key={it} style={[styles.intent, it === intent && styles.intentActive]} onPress={() => setIntent(it)} testID={`nb-intent-${it}`}>
            <Text style={[styles.intentText, it === intent && styles.intentTextActive]}>{t(`circle.noticeboard.intent.${it}`)}</Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.composerRow}>
        <ThemedTextInput
          style={styles.input} value={text} onChangeText={setText}
          placeholder={t(`circle.noticeboard.placeholder.${intent}`)} placeholderTextColor={theme.color.inkSoft}
          onSubmitEditing={submitPost} testID="nb-input"
        />
        {/* Sealed-only: the 📎 shows ONLY when this circle has a media gateway (p2/p3). A p0/p1
            circle resolves no composition → `media` null → NO attach button (web parity
            `circleMedia ? ... : null`), so a user never picks an image only to hit the wrapper's
            sealed-only refusal. Text posting stays unconditional below. */}
        {media ? (
          <Pressable style={styles.attach} onPress={attachImage} testID="nb-attach"><Text style={styles.attachText}>📎</Text></Pressable>
        ) : null}
        <Pressable style={styles.post} onPress={submitPost} testID="nb-post"><Text style={styles.postText}>{t('circle.noticeboard.post')}</Text></Pressable>
      </View>
      {(() => {
        // the proposed labels as chips (the shared `labelChips`): off until tapped; the post carries the ones switched on
        const { chips, costKey } = labelChips({ text, on: labelsOn });
        if (!chips.length && !costKey) return null;
        return (
          <View style={styles.labels} testID="nb-labels">
            {chips.length ? <Text style={styles.labelsNote}>{t('circle.labels.title')}</Text> : null}
            {chips.map((c) => (
              <Pressable key={c.label} style={[styles.label, !c.on && styles.labelOff]} accessibilityRole="button"
                accessibilityState={{ selected: c.on }}
                accessibilityLabel={t(c.on ? 'circle.labels.chip_on' : 'circle.labels.chip_off', { label: c.label })}
                onPress={() => setLabelsOn((on) => toggleLabel(on, c.label))} testID={`nb-label-${c.label}`}>
                <Text style={[styles.labelText, !c.on && styles.labelTextOff]}>{c.label}</Text>
              </Pressable>
            ))}
            {costKey ? <Text style={styles.labelsNote}>{t(costKey)}</Text> : null}
          </View>
        );
      })()}
      {attachment && (
        <View style={styles.attachPreview} testID="nb-attach-preview">
          <Image source={{ uri: attachment.thumbnail }} style={styles.attachThumb} />
          <Pressable style={styles.attachRemove} onPress={() => setAttachment(null)} testID="nb-attach-remove">
            <Text style={styles.attachRemoveText}>✕</Text>
          </Pressable>
        </View>
      )}
      {intent === 'lend' && (
        <View style={styles.dueRow}>
          <Text style={styles.dueLabel}>{t('circle.noticeboard.due')}</Text>
          <ThemedTextInput style={styles.dueInput} value={dueText} onChangeText={setDueText} placeholder="YYYY-MM-DD" placeholderTextColor={theme.color.inkSoft} autoCapitalize="none" testID="nb-due" />
        </View>
      )}
      </>)}
      {busy && <Text style={styles.busy}>{t('circle.noticeboard.posting')}</Text>}
      {error && <Text style={styles.error}>{t(error, errorVars)}</Text>}

      {quietOffer?.word ? (
        <View style={styles.quietOffer} testID="nb-quiet-offer">
          <Text style={styles.quietOfferText}>{t('circle.match.quiet_offer', { label: quietOffer.word })}</Text>
          <View style={styles.notForMe}>
            <Btn variant="primary" label={t('circle.match.quiet_offer_yes')} onPress={() => answerQuietOffer(true)} testID="nb-quiet-offer-yes" />
            <Btn variant="quiet" label={t('circle.match.quiet_offer_no')} onPress={() => answerQuietOffer(false)} testID="nb-quiet-offer-no" />
          </View>
        </View>
      ) : null}
      {posts.length === 0 ? (
        <Text style={styles.empty}>{t('circle.noticeboard.empty')}</Text>
      ) : posts.map((p) => (
        <View key={p.id} style={styles.postRow} testID={`nb-post-${p.id}`}>
          <View style={[styles.badge, styles[`badge_${p.type}`] || styles.badge_ask]}>
            <Text style={styles.badgeText}>{t(`circle.noticeboard.intent.${p.type || 'ask'}`)}</Text>
          </View>
          <Text style={styles.postText2}>{p.text}</Text>
          {/* a post written here that has not left this device says so (shared: followItemDelivery; web: itemDeliveryLine.js) */}
          <ItemDeliveryLine presentation={deliveryOf(p)} itemId={p.id ?? ''} />
          {/* Who posted it. web≡mobile with circleNoticeboard.js's meta line — this tab showed no
              author at all, so a board of asks was a board of anonymous asks. */}
          {p.addedByLabel ? (
            <Text style={styles.postMeta} testID={`nb-author-${p.id}`}>{p.addedByLabel}</Text>
          ) : null}
          {embedChipsOf(p).length > 0 && (
            <View style={styles.embeds}>
              <Text style={styles.embedsLabel}>{t('circle.embed.see_also')}</Text>
              {embedChipsOf(p).map((e) => {
                const typeKey = embedTypeLabelKey(e.type);
                const typeLabel = t(typeKey);
                const typeText = (typeLabel && typeLabel !== typeKey) ? typeLabel : e.type;
                const screen = screenForEmbedType(e.type);
                const tappable = !!(screen && !e.locked && typeof onEmbedOpen === 'function');
                const label = `${e.icon} ${typeText}: ${e.label ?? shortRef(e.ref)}`;
                return tappable ? (
                  <Pressable key={e.ref} style={styles.embed} testID={`nb-embed-${e.ref}`}
                    onPress={() => onEmbedOpen({ type: e.type, ref: e.ref, screen })}>
                    <Text style={styles.embedText}>{label}</Text>
                  </Pressable>
                ) : (
                  <View key={e.ref} style={styles.embed} testID={`nb-embed-${e.ref}`}>
                    <Text style={styles.embedText}>{label}</Text>
                  </View>
                );
              })}
            </View>
          )}
          {Array.isArray(p.attachments) && p.attachments.length > 0 && (
            <View style={styles.attachments}>
              {p.attachments.filter((a) => a?.thumbnail).map((att) => (
                <Pressable key={att.id} onPress={() => viewAttachment(p, att)} testID={`nb-att-${att.id}`}>
                  <Image source={{ uri: att.thumbnail }} style={styles.postAtt} />
                </Pressable>
              ))}
            </View>
          )}
          {p.judgeNote ? <Text style={styles.judgeNote}>{p.judgeNote}</Text> : null}
          {p.resonance?.reason ? (
            <Text style={styles.resonance}>{`✨ ${t('circle.noticeboard.resonates', { reason: p.resonance.reason })}`}</Text>
          ) : null}
          {notForMeChoices(p) ? (
            <View style={styles.notForMe}>
              <Btn variant="quiet" label={t('circle.match.not_for_me')} onPress={() => setNotForMeOpen(notForMeOpen === p.id ? null : p.id)} testID={`nb-notforme-${p.id}`} />
              {notForMeOpen === p.id ? (
                <>
                  <Btn variant="quiet" label={t('circle.match.not_this_post')} onPress={() => notForMe(p)} testID={`nb-notforme-post-${p.id}`} />
                  {notForMeChoices(p).words.map((word) => (
                    <Btn key={word} variant="quiet" label={t('circle.match.stop_label', { label: word })} onPress={() => notForMe(p, word)} testID={`nb-notforme-label-${p.id}-${word}`} />
                  ))}
                </>
              ) : null}
            </View>
          ) : null}
          <View style={styles.actions}>
            {!p.mine && <Chip label={t('circle.noticeboard.action.respond')} onPress={() => runAction('respond', p)} />}
            {p.type === 'lend' && p.mine && <Chip label={t('circle.noticeboard.action.assign')} onPress={() => runAction('assign', p)} />}
            {p.type === 'lend' && p.mine && <Chip label={t('circle.noticeboard.action.returned')} onPress={() => runAction('markReturned', p)} />}
            {(Array.isArray(p.responders) ? p.responders : []).map((r) => (
              <Chip key={`accept-${r.webid}`} label={t('circle.noticeboard.action.accept', { name: r.label ?? t(r.labelKey) })} onPress={() => runAction('accept', p, r.webid)} />
            ))}
            {p.mine && <Chip label={t('circle.noticeboard.action.cancel')} onPress={() => runAction('cancel', p)} />}
            {!p.mine && <Chip label={t('circle.noticeboard.action.report')} muted onPress={() => runAction('report', p)} />}
            {!p.mine && <Chip label={t('circle.noticeboard.action.mute')} muted onPress={() => runAction('mute', p)} />}
          </View>
          {p.mine && Array.isArray(p.matches) && p.matches.length > 0 && (
            <CircleOfferingMatchesScreen
              matches={p.matches.map((m) => ({ id: m.webid, label: m.label, offering: m.offering, source: 'human', away: m.away === true }))}
              askText={p.text ?? ''}
              onSendAsk={typeof askOffering === 'function' ? (row, text) => sendOfferingAsk({ ask: askOffering, circleId, who: row.id, offering: row.offering, text }) : null}
              onAsk={(row) => askMatch(p, row.id)}
              onSkip={(row) => skipMatch(p, row.id)} />
          )}
          {replyingTo === p.id && (
            <View style={styles.replyRow}>
              <ThemedTextInput style={styles.replyInput} value={replyText} onChangeText={setReplyText} placeholder={t('circle.noticeboard.respond_prompt')} placeholderTextColor={theme.color.inkSoft} onSubmitEditing={() => submitReply(p)} testID={`nb-reply-${p.id}`} autoFocus />
              <Pressable style={styles.post} onPress={() => submitReply(p)}><Text style={styles.postText}>{t('circle.contacts.send')}</Text></Pressable>
            </View>
          )}
          {assigningTo === p.id && (
            <View style={styles.replyRow}>
              <ThemedTextInput style={styles.replyInput} value={assignText} onChangeText={setAssignText} placeholder={t('circle.noticeboard.assign_prompt')} placeholderTextColor={theme.color.inkSoft} autoCapitalize="none" onSubmitEditing={() => submitAssign(p)} testID={`nb-assign-${p.id}`} autoFocus />
              <Pressable style={styles.post} onPress={() => submitAssign(p)}><Text style={styles.postText}>{t('circle.noticeboard.action.assign')}</Text></Pressable>
            </View>
          )}
        </View>
      ))}

      {/* S5 — full-size image viewer. */}
      <Modal visible={!!viewing} transparent animationType="fade" onRequestClose={() => setViewing(null)}>
        <Pressable style={styles.viewerBackdrop} onPress={() => setViewing(null)} testID="nb-att-viewer">
          {viewing?.uri ? <Image source={{ uri: viewing.uri }} style={styles.viewerImage} resizeMode="contain" /> : null}
          {/* the line under the picture: the viewer's own words (a file from before this version), or waiting */}
          {viewing?.note ? <Text style={styles.viewerNote}>{t(viewing.note)}</Text>
            : viewing?.pending ? <Text style={styles.viewerNote}>{t('circle.noticeboard.attach_fetching')}</Text> : null}
        </Pressable>
      </Modal>
    </View>
  );
}

function Chip({ label, onPress, muted }) {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  return (
    <Pressable style={[styles.chip, muted && styles.chipMuted]} onPress={onPress}>
      <Text style={[styles.chipText, muted && styles.chipTextMuted]}>{label}</Text>
    </Pressable>
  );
}

const makeStyles = (theme) => StyleSheet.create({
  wrap: { gap: 12, paddingVertical: 4 },
  intents: { flexDirection: 'row', gap: 6 },
  intent: { paddingVertical: 5, paddingHorizontal: 12, borderRadius: 14, borderWidth: 1, borderColor: theme.color.line },
  intentActive: { backgroundColor: theme.color.accent, borderColor: theme.color.accent },
  intentText: { fontSize: 13, fontWeight: '600', color: theme.color.inkSoft },
  intentTextActive: { color: theme.color.white },
  composerRow: { flexDirection: 'row', gap: 8 },
  readOnlyNote: { fontSize: 13, color: theme.color.inkSoft, marginBottom: 8 },
  input: { flex: 1, fontSize: 14, paddingVertical: 10, paddingHorizontal: 12, borderWidth: 1, borderColor: theme.color.line, borderRadius: theme.radius.md, color: theme.color.ink, backgroundColor: theme.color.white },
  post: { paddingVertical: 10, paddingHorizontal: 16, borderRadius: theme.radius.md, backgroundColor: theme.color.accent, justifyContent: 'center' },
  postText: { fontSize: 14, fontWeight: '600', color: theme.color.white },
  labels: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, paddingTop: 6 },
  labelsNote: { width: '100%', fontSize: 11.5, color: theme.color.inkSoft },
  label: { borderWidth: 1, borderColor: theme.color.ink, backgroundColor: theme.color.paper, paddingVertical: 3, paddingHorizontal: 8 },
  labelOff: { borderStyle: 'dashed', borderColor: theme.color.inkSoft },
  labelText: { fontFamily: theme.font.mono, fontSize: 11, color: theme.color.ink },
  labelTextOff: { color: theme.color.inkSoft, textDecorationLine: 'line-through' },
  busy: { fontSize: 12, color: theme.color.inkSoft, fontStyle: 'italic' },
  error: { fontSize: 13, color: '#b3261e' },
  empty: { fontSize: 14, color: theme.color.inkSoft, paddingVertical: 12 },
  postRow: { padding: 12, borderWidth: 1, borderColor: theme.color.line, borderRadius: theme.radius.md, backgroundColor: theme.color.white, gap: 4 },
  badge: { alignSelf: 'flex-start', paddingVertical: 2, paddingHorizontal: 8, borderRadius: 10 },
  badge_ask: { backgroundColor: '#fdeede' },
  badge_offer: { backgroundColor: '#e6f0e9' },
  badge_lend: { backgroundColor: '#e8eef6' },
  postMeta:  { fontSize: 12, opacity: 0.7, marginTop: 2 },
  badgeText: { fontSize: 11, fontWeight: '700', color: theme.color.ink, textTransform: 'uppercase' },
  postText2: { fontSize: 14, color: theme.color.ink, lineHeight: 20 },
  // embeds[] — cross-object reference chips.
  embeds: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 2 },
  embedsLabel: { fontSize: 10, color: theme.color.inkSoft, textTransform: 'uppercase', letterSpacing: 0.4 },
  embed: { borderWidth: 1, borderColor: theme.color.line, backgroundColor: theme.color.card, borderRadius: 999, paddingVertical: 2, paddingHorizontal: 9 },
  embedText: { fontSize: 12, color: theme.color.ink },
  attach: { paddingVertical: 10, paddingHorizontal: 12, borderRadius: theme.radius.md, borderWidth: 1, borderColor: theme.color.line, justifyContent: 'center' },
  attachText: { fontSize: 16 },
  attachPreview: { alignSelf: 'flex-start', marginTop: 4 },
  attachThumb: { width: 96, height: 96, borderRadius: theme.radius.md, borderWidth: 1, borderColor: theme.color.line },
  attachRemove: { position: 'absolute', top: -8, right: -8, width: 22, height: 22, borderRadius: 11, borderWidth: 1, borderColor: theme.color.line, backgroundColor: theme.color.white, alignItems: 'center', justifyContent: 'center' },
  attachRemoveText: { fontSize: 12, color: theme.color.ink },
  attachments: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginVertical: 2 },
  postAtt: { width: 120, height: 120, borderRadius: theme.radius.md, borderWidth: 1, borderColor: theme.color.line },
  viewerBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.85)', alignItems: 'center', justifyContent: 'center', padding: 16, gap: 10 },
  viewerImage: { width: '100%', height: '85%' },
  viewerNote: { color: theme.color.white, fontSize: 13, opacity: 0.85 },
  resonance: { fontSize: 12, color: theme.color.accent, marginTop: 4, fontWeight: '600' },
  judgeNote: { fontSize: theme.type.meta, color: theme.color.inkSoft, marginTop: theme.space.xs },
  notForMe: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  quietOffer: { borderWidth: 1, borderColor: theme.color.ink, padding: 10, marginBottom: 8, gap: 4 },
  quietOfferText: { fontSize: 13, color: theme.color.ink },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  chip: { paddingVertical: 4, paddingHorizontal: 10, borderRadius: 12, borderWidth: 1, borderColor: theme.color.accent },
  chipMuted: { borderColor: theme.color.line },
  chipText: { fontSize: 12, fontWeight: '600', color: theme.color.accent },
  chipTextMuted: { color: theme.color.inkSoft },
  replyRow: { flexDirection: 'row', gap: 8, marginTop: 6 },
  replyInput: { flex: 1, fontSize: 14, paddingVertical: 8, paddingHorizontal: 10, borderWidth: 1, borderColor: theme.color.line, borderRadius: theme.radius.md, color: theme.color.ink, backgroundColor: theme.color.white },
  dueRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dueLabel: { fontSize: 13, color: theme.color.inkSoft },
  dueInput: { flex: 1, fontSize: 14, paddingVertical: 8, paddingHorizontal: 10, borderWidth: 1, borderColor: theme.color.line, borderRadius: theme.radius.md, color: theme.color.ink, backgroundColor: theme.color.white },
});
