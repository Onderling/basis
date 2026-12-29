/**
 * basis-mobile v2 — "My data" screen (RN, S5 parity).
 *
 * RN mirror of web's circleMyData: where your data lives (getDataLocation +
 * podSignInStatus), the getPrivacyNotice disclosure, a getMetrics usage snapshot,
 * and the S5 key-management actions (reveal recovery phrase · restore).
 * Self-contained: loads + mutates via the injected pinboard-capable `callSkill`.
 * The restore flow reuses the existing RN wizard modal — no reimpl.
 */
import Btn from './Btn.js';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, Pressable, ScrollView, StyleSheet, Modal, Alert, Share, Switch } from 'react-native';
import { t, lang, setLang } from '../../core/localisation.js';
import { saveFileToChosenPlace, fileSaveWords } from '../../core/fileSave.js';   // the recovery file, kept where the person chooses
import { useTheme, useThemePref } from './themeContext.js';
import { FAB_CLEARANCE } from './fab.js';
import { useSettingsFoundStyle } from './Parts.js';
import { SETTINGS_FOUND_MARK_MS } from '../../../../basis/src/v2/settingsSearch.js';

// the section "Find a setting" opened this screen at: its Section wears the brief mark (web: .is-settings-found)
const FoundSection = createContext(false);
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { surfacePrefStore } from '../../core/surfacePrefStore.js';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createRelayPrefStore, asyncStorageRelayIo, relaySavedLine, RELAY_URL_PLACEHOLDER } from '../../../../basis/src/v2/relayPref.js';
import { saveRelayWithCode } from '../../../../basis/src/v2/relayCodes.js';   // the tester code typed beside the address
// The two delivery settings — one store, because they are two knobs on the same question (how much does
// the network learn in exchange for the message arriving). web≡mobile via deliverySettings.js.
import {
  createDeliverySettingsStore, asyncStorageDeliveryIo,
} from '../../../../basis/src/v2/deliverySettings.js';
// P1 §4 tail — how long this device keeps conversations. ONE control (the chat window); plumbing
// follows it and the audit trail uses it as a DETAIL window, compacting past it. web≡mobile.
import {
  RETENTION_CHOICES_DAYS, normalizeRetentionDays, daysToMs,
} from '../../../../basis/src/v2/retentionPref.js';
// "Never share my global address" (J-CS8) — the strictest privacy position in the product: one address
// across everything is what links a person's circles together.
import { SHARE_NKN_ADDRESS_PARAM_KEY } from '../../../../basis/src/v2/addressSharing.js';
import { ownActionsLines, OWN_RECORD_KEY } from '../../../../basis/src/ownActions.js';   // the record's row (web twin)
// CONNECTIONS — the same shared projections the web shell paints from, so the two shells cannot
// drift on what a connection may see or do (invariant 2: web ≡ mobile by construction).
import {
  connectionRows, connectionOpChoices, connectionSectionChoices, connectionSelfChoice, connectionCircles,
  connectionOpOff, connectionGrantableOps, connectionAsksFirst,
} from '../../../../basis/src/v2/connections.js';
import { connectionCeilingChoices, ceilingOf } from '../../../../basis/src/v2/connectionCeiling.js';   // the form's ceiling (web twin)
import { createAppScreenPairing } from '../../../../basis/src/v2/appScreenPairing.js';
import QrScannerModal from '../../rn/QrScannerModal.js';
import { makeSyncSelection, SYNC_SILOS, SYNC_SILO_PARAM_KEYS, SYNC_KRINGEN_OFF_PARAM_KEY, SYNC_FILE_BYTES_PARAM_KEY, parseKringenOff, serializeKringenOff } from '../../../../basis/src/v2/syncSelection.js';
import { makeThisDevicePrimary, makePrimaryResultWords } from '../../../../basis/src/v2/circleAddressAnnounce.js';
import { CONNECTION_MANIFESTS } from '../../../../basis/src/v2/connectionManifests.js';
import UserLlmSettings from './UserLlmSettings.js';
import RestoreFromMnemonicWizardModal from '../../../../basis/src/rn/wizards/restoreFromMnemonicWizardModal.js';
import { DEFAULT_ISSUER } from '@onderling/oidc-session-rn';   // the one provider list (the settings wizard reads it too)
import RecoveryFileWizardModal from '../../../../basis/src/rn/wizards/recoveryFileWizardModal.js';
import { historyStatusLine } from '../../../../basis/src/v2/historyMirror.js';
import { POD_MEMBER_LISTS_PARAM_KEY } from '../../../../basis/src/v2/paramsService.js';
import { podStatusLine } from '../../../../basis/src/v2/podStatusLine.js';
import { START_SCREEN_CHOICES } from '../../../../basis/src/v2/startScreen.js';
import { plusDialFor, PLUS_MIDDLE_KEY, PLUS_MIDDLE_CHOICES, PLUS_MIDDLE_NONE } from '../../../../basis/src/v2/plusDial.js';
import { renderMobile } from '@onderling/app-manifest';
import { forgetCircleSealStrategies } from '../../core/circlePods.js';
import { pickRecoveryFile } from '../../core/pickRecoveryFile.js';
import EnrollDeviceModal from './EnrollDeviceModal.js';
import ReceivePersonasModal from './ReceivePersonasModal.js';
import { useRelayQuestion } from './RelayQuestionModal.js';
import CeremonyFlowModal from './CeremonyFlowModal.js';
import { deviceDelegationsOf, ownedNodesOf } from '@onderling/agent-registry';
// MY AGENTS — what another agent may do on a node the person owns: the picker read and the grant's line are shared with web.
import { loadCompanionGrantPicker, companionGrantText, loadCompanionGrantRows, companionRevokeText, pendingRevokeLine } from '../../../../basis/src/v2/companionGrant.js';
import { enableNativePush, disableNativePush, getNativePushState } from '../../v2/nativePush.js';
import { basisManifest } from '../../../../basis/src/index.js';
import { personWeekOn, switchPersonWeek } from '../../../../basis/src/v2/personWeekOverview.js';
import Constants from 'expo-constants';
import { deviceListWords } from '../../../../basis/src/v2/mijWords.js';   // never the d-… id on screen
import PodProviderPicker from './PodProviderPicker.js';   // the one provider list + the free address (the restore screen shares it)
import ThemedTextInput from './ThemedTextInput.js';   // every text input's colours come from the theme (lint-themed-inputs)
import OwnerPhraseTypeBack from './OwnerPhraseTypeBack.js';
import { createOnboardingFlags, asyncStorageOnboardingIo } from '../../../../basis/src/v2/onboardingFlags.js';
import { revealSaid } from '../../../../basis/src/v2/ownerPhraseWords.js';

const CHAT_AI_KEY = { on: 'chat_ai_on', 'circle-off': 'chat_ai_circle_off', 'no-llm': 'chat_ai_no_llm', 'no-provider': 'chat_ai_no_provider' };

export default function CircleMyDataScreen({ circles = [], screenOffer = null, onScreenOfferTaken = null, selvesOn = null, showBotActions = false, callSkill, onBack, chatAi, userLlm, onSaveUserLlm, validateUserLlm, onSetRelay, onReconnectPeer, agent = null,
  eventLog = null,
  // what this person used most, per circle, ON THIS DEVICE (`usageRows`) — never synced; `onClearFrequent` forgets it
  frequent = [], onClearFrequent = null,
  // the doors that sat on Mij, DECLARED in the manifest (`myDataActions`): the view each opens → what opens it here
  doors = {},
  // the person's own week overview (a row in their own store, switched here): the clock, or null on a shell without one
  personClock = null,
  // a settings group's screen: the section ids to paint, in order (`settingsGroupFor`), and its title; absent ⇒ the
  // old My data page, which paints every section NOT declared under the gear
  only = null, groupTitle = null,
  // the section "Find a setting" opened this screen at: scrolled into view and marked briefly; `onFocusShown` once done
  focus = null, onFocusShown = null,
  // the switcher's set — this device's selves and the ones ticked — so the pairing form asks which self a screen is for
  selfSet = null }) {
  // Reactive theme — reading it at render time is what lets the display-theme
  // toggle below recolour THIS screen live (module-level StyleSheets can't).
  const theme = useTheme();
  const insets = useSafeAreaInsets();   // clear the status bar: the back link and the title sat under it
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const [themePref, setThemePref] = useThemePref();
  // Section / KV close over the render-time `styles` so they recolour with the theme.
  const foundStyle = useSettingsFoundStyle();
  const Section = useCallback(function Section({ title, children }) {
    const marked = useContext(FoundSection);
    return (
      <View style={[styles.section, marked && foundStyle]}>
        <Text style={styles.sectionTitle}>{title}</Text>
        {children}
      </View>
    );
  }, [styles, foundStyle]);
  // a section of one act or two: the button says what it does, so no heading
  const ActSection = useCallback(function ActSection({ children }) {
    const marked = useContext(FoundSection);
    return <View style={[styles.section, marked && foundStyle]}>{children}</View>;
  }, [styles, foundStyle]);
  // "Find a setting": the found section is marked for a moment, and the page scrolls to it once it is laid out
  const scrollRef = useRef(null);
  const [found, setFound] = useState(null);
  const scrolledRef = useRef(false);
  useEffect(() => {
    if (typeof focus !== 'string') return undefined;
    setFound(focus); scrolledRef.current = false;
    const h = setTimeout(() => { setFound(null); onFocusShown?.(); }, SETTINGS_FOUND_MARK_MS);
    return () => clearTimeout(h);
  }, [focus]);   // eslint-disable-line react-hooks/exhaustive-deps
  const onSlotLayout = (id) => (id === focus ? (e) => {
    if (scrolledRef.current) return;
    scrolledRef.current = true;
    scrollRef.current?.scrollTo({ y: Math.max(0, e.nativeEvent.layout.y - theme.space.lg), animated: true });
  } : undefined);
  const KV = useCallback(({ k, v }) => (
    <View style={styles.kv}>
      <Text style={styles.k}>{k}</Text>
      <Text style={styles.v}>{v}</Text>
    </View>
  ), [styles]);
  const [dataLocation, setDataLocation] = useState({});
  // Re-read tick for the history-mirror row (the flip is live on the agent; the row re-reads it).
  const [, setHistoryTick] = useState(0);
  // the record of what you do (ownActions.js): repaint after a switch or a wipe; the wipe's first tap arms it
  const [, setOwnTick] = useState(0);
  const [ownWipeArmed, setOwnWipeArmed] = useState(false);
  const [ownWiped, setOwnWiped] = useState(null);
  const [podStatus, setPodStatus] = useState({});
  // The pod session as the `whoami` op reports it — `ok:false` means this build has no pod session
  // capability at all, which is what used to be read off the presence of a `podAuth` prop.
  const [session, setSession] = useState(null);
  // cluster J — pod sign-in entry (the v2 UI had none; sign-in was stranded in the hidden ChatScreen).
  const [issuer, setIssuer] = useState(DEFAULT_ISSUER.url);
  const [signingIn, setSigningIn] = useState(false);
  const [signInErr, setSignInErr] = useState('');
  const [privacy, setPrivacy] = useState([]);
  const [metrics, setMetrics] = useState({});
  const [wizard, setWizard] = useState(null);          // 'restore' | 'enroll' | 'receive-personas' | null
  const [devices, setDevices] = useState([]);          // enrolled-device rows (registry delegations)
  const [companions, setCompanions] = useState([]);    // the nodes this person owns: [{node, short}]
  const [companionsPending, setCompanionsPending] = useState(null);   // "intrekken onderweg bij n companion(s)", or null
  // the open grant on one node: {node, picker (null while asked), to, picked: family ids, line (how it ended)}
  const [grant, setGrant] = useState(null);
  // who each node granted: { [node]: {ok, rows: [{to, label, may}]} | {ok: false, message}, said?: string }
  const [holders, setHolders] = useState({});
  const loadHolders = useCallback(async (node, said = null) => {
    const r = await loadCompanionGrantRows({ callSkill, node, t }).catch(() => null);
    setHolders((h) => ({ ...h, [node]: { ...(r ?? { ok: false, message: t('circle.companionGrant.failed') }), said } }));
  }, [callSkill]);
  useEffect(() => { for (const c of companions) loadHolders(c.node); }, [companions, loadHolders]);
  // THE IDENTITY LINK (`/koppel`) — this person's Basis identity linked to their row on a household bot: the link the
  // bot sent, pasted here; the shared view says which bot and makes the line (this device's statement) and the code;
  // the bot's statement makes the bot a contact (the agent's lane entry), and "linked" is said here when it lands.
  // {text, view, made, linked} | null. Web parity: the `#koppel-bot=` sheet (identityLinkSheet.js).
  const [botLink, setBotLink] = useState(null);
  useEffect(() => agent?.identityLinks?.onLinked?.((e) => {
    if (!e?.unlinked) setBotLink((b) => (b?.view?.bot?.ok && b.view.bot.botAddress === e.bot ? { ...b, linked: true } : b));
  }), [agent]);
  const [connections, setConnections] = useState([]);  // paired views ("gekoppelde apparaten")
  const [offerText, setOfferText] = useState('');      // the pasted (or scanned) onderling-connect:// code
  // THE SHARED PAIRING (web parity): offer → the code picked from three → the grant; the only way to `grantSurface`
  const screenPairing = useMemo(() => createAppScreenPairing({
    callSkill,
    relays: () => { try { return (agent?.relays?.list?.() ?? []).map((r) => r?.url).filter(Boolean); } catch { return []; } },
  }), [callSkill, agent]);
  const [pairCodes, setPairCodes] = useState(null);   // the three codes to pick from, while an offer waits
  const [pairPicked, setPairPicked] = useState(false); // the right code was picked: the ticks are shown
  const [pairNote, setPairNote] = useState(null);      // what the pairing says (pick the code / why it was refused)
  const [scanOpen, setScanOpen] = useState(false);
  const onOfferText = useCallback(async (text) => {
    setOfferText(text); setPairCodes(null); setPairPicked(false);
    const v = String(text ?? '').trim();
    if (!v) { setPairNote(null); screenPairing.cancel(); return; }
    const r = await screenPairing.offer(v);
    if (!r.ok) { setPairNote(t(`circle.mydata.connection_offer_${r.reason}`)); return; }
    setPairNote(t('circle.mydata.connection_pick_code'));
    setPairCodes(r.codes);
  }, [screenPairing]);
  // a connect code scanned on Me: into the field once, read as if typed (the person still picks the screen's code)
  useEffect(() => {
    if (typeof screenOffer !== 'string' || !screenOffer) return;
    onScreenOfferTaken?.();
    onOfferText(screenOffer);
  }, [screenOffer, onOfferText, onScreenOfferTaken]);
  const onPickCode = useCallback(async (code) => {
    setPairCodes(null);
    const r = await screenPairing.pick(code);
    if (!r.ok) { setPairNote(t(`circle.mydata.connection_offer_${r.reason}`)); setPairPicked(false); return; }
    setPairNote(t('circle.mydata.connection_recognised', { name: r.label || '' }));
    setPairPicked(true);
  }, [screenPairing]);
  const [pickedOps, setPickedOps] = useState([]);      // what the new connection may DO
  // which self the screen is for, on a device holding more than one (the active self preselected; `null` = not chosen)
  const selfChoice = useMemo(() => connectionSelfChoice({ held: selfSet?.held ?? [], on: selfSet?.on ?? [] }), [selfSet]);
  const [pickedSelf, setPickedSelf] = useState(null);
  const [selfMissing, setSelfMissing] = useState(false);
  const [pickedSections, setPickedSections] = useState([]); // what it may SEE
  const [pickedCeiling, setPickedCeiling] = useState(() => ceilingOf(null)); // up to which weight it runs without asking
  // The circles a connection can be granted sight of, and the sync choice per circle: the LAUNCHER's own list, handed
  // down, so this screen shows what the launcher shows and follows it when the circles change (web parity: the web
  // reads the launcher's `circlesCache` the same way). It used to load its own list once, at open and after a sign-in.
  const circlesForConnections = useMemo(() => connectionCircles(circles), [circles]);
  // The SHARED list, not this shell's dispatch catalogue. Reusing the catalogue here made the mobile menu a
  // different set from web's — including pinboard, whose manifest declares 92 ops — so the same person
  // pairing the same screen was offered materially different authority depending on which shell they
  // happened to use. Both shells and the A2A surface now read one list (invariant 2, by construction).
  const manifestsForConnections = CONNECTION_MANIFESTS;
  const [revokeTarget, setRevokeTarget] = useState(null);   // deviceId under the revoke ceremony
  const [mnemonic, setMnemonic] = useState(null);      // { words } | null when closed
  const [phraseStep, setPhraseStep] = useState(null);   // 'confirm' (type the words back) | 'check' | null
  // the same mark Vandaag's key card reads: words typed back here end that card too
  const onboardingFlags = React.useMemo(() => createOnboardingFlags(asyncStorageOnboardingIo(AsyncStorage)), []);
  const [push, setPush] = useState({ supported: false, granted: false });   // S6.6 native push
  const [surfacePref, setSurfacePref] = useState(surfacePrefStore.get());    // S6.C surface preference
  const setPref = useCallback((v) => { surfacePrefStore.set(v).then(() => setSurfacePref(v)).catch(() => {}); }, []);

  // In-app relay setting — point the no-server cross-device relay at a reachable server WITHOUT a rebuild
  // (web≡mobile via relayPref.js). agentBundle/hostOps read this at connect; applies on the next app open.
  const relayStore = React.useMemo(() => createRelayPrefStore(asyncStorageRelayIo(AsyncStorage)), []);
  const [relayInput, setRelayInput] = useState('');
  const [relayCode, setRelayCode] = useState('');   // the relay operator's tester code, typed hidden; cleared once kept
  const [relayNote, setRelayNote] = useState('');
  useEffect(() => { relayStore.get().then(setRelayInput).catch(() => {}); }, [relayStore]);
  const saveRelay = useCallback(async () => {
    try {
      // ONE implementation of "set the relay" — the launcher's `set-relay` op (it surfaces save
      // errors, echoes the register, reads the STORED value back, and live-reconnects). This screen
      // used to hand-roll a second save beside it that swallowed write errors and reported the INPUT
      // as saved: twice on the A33 the note said "Connected via …" while nothing had persisted (once
      // it even connected to a port only the register still remembered). A door reports what the one
      // implementation did, or it reports fiction.
      if (typeof onSetRelay === 'function') {
        setRelayNote(t('circle.mydata.relay_saving'));
        // a tester code typed beside the address is kept for it first (`saveRelayWithCode`, web parity)
        const r = await saveRelayWithCode({ callSkill, url: relayInput, code: relayCode,
          apply: (url) => onSetRelay(url ? { url } : { clear: true }) });
        if (typeof r?.effective === 'string') setRelayInput(r.effective);
        const line = relaySavedLine(r);
        setRelayNote(t(line.key, line.vars));
        return;
      }
      // Older hosts without the op seam: the legacy write path (cache + register echo), reload applies.
      const saved = await relayStore.set(relayInput);
      callSkill?.('params', 'set-param', { key: 'relay.url', value: saved ?? '' })
        ?.catch?.(() => { /* the cache stands */ });
      setRelayInput(saved);
      // this host keeps no tester code: a typed one is said to be refused, never dropped in silence
      const line = relaySavedLine({ ok: true, effective: saved, reload: true, ...(relayCode.trim() ? { codeNotKept: true } : {}) });
      setRelayNote(t(line.key, line.vars));
    } catch (e) { setRelayNote(t('circle.mydata.relay_error', { msg: e?.message ?? '' })); }
    finally { setRelayCode(''); }   // the hidden box is emptied after every save, a failed one too
  }, [callSkill, relayStore, relayInput, relayCode, onSetRelay]);
  // The relay question (there is no default relay): an add-device offer asks when this device knows none, and the
  // answer goes through the same one set-relay implementation as the field above.
  const { askRelayIfNone, relayQuestionModal } = useRelayQuestion(useCallback(
    (url) => (typeof onSetRelay === 'function' ? onSetRelay({ url }) : relayStore.set(url)),
    [onSetRelay, relayStore],
  ), callSkill ?? null);

  // The connection-point LIST (Nearby step I) — the relay field above sets one url; this shows every point
  // the device knows, which circles ride each, and what removing one would cost.
  // the person's own week overview: on · off · null while it loads or switches (undefined: no clock here)
  const [weekOn, setWeekOn] = useState(undefined);
  const weekMe = useRef(null);
  useEffect(() => {
    let alive = true;
    (async () => {
      const clock = personClock ? await personClock : null;
      const me = (await callSkill?.('pinboard', 'whoAmI', {}).catch(() => null))?.webid ?? null;
      weekMe.current = me;
      if (alive && clock && me) setWeekOn(personWeekOn(clock.book, me));
    })().catch(() => {});
    return () => { alive = false; };
  }, [personClock, callSkill]);
  const toggleWeek = useCallback(async () => {
    const clock = personClock ? await personClock : null;
    if (!clock || !weekMe.current) return;
    const next = !personWeekOn(clock.book, weekMe.current);
    setWeekOn(null);
    try { await switchPersonWeek(clock.book, weekMe.current, next); } catch { /* shown as it stands below */ }
    setWeekOn(personWeekOn(clock.book, weekMe.current));
  }, [personClock]);

  const deliveryStore = React.useMemo(
    () => createDeliverySettingsStore(asyncStorageDeliveryIo(AsyncStorage)), [],
  );
  const [delivery, setDelivery] = useState({ sendReceipts: true, allowFallback: false });
  useEffect(() => { deliveryStore.get().then(setDelivery).catch(() => {}); }, [deliveryStore]);
  const toggleDelivery = useCallback(async (patch) => {
    try { setDelivery(await deliveryStore.set(patch)); } catch { /* keep the old view */ }
  }, [deliveryStore]);

  // P1 §4 tail — the retention choice, applied LIVE (setRetention prunes at once) so a shortened
  // window shows immediately rather than after a restart.
  // The address-sharing setting lives in the parameter register since the consolidation — the
  // read is the live enforced value, the write goes through the one kind-gated set-param.
  const shareNknAddress = agent ? agent.getParamValue?.(SHARE_NKN_ADDRESS_PARAM_KEY) !== false : null;
  // What THIS device keeps (sync-policy §11) — read live from the register; written through the one set-param.
  const [, setSyncTick] = useState(0);
  const syncSel = agent ? makeSyncSelection({ getParamValue: (k) => agent.getParamValue?.(k) }) : null;
  const setSync = useCallback(async ({ silo, value, fileBytes, kringId, on } = {}) => {
    const set = (key, v) => callSkill('params', 'set-param', { key, value: v });
    try {
      if (silo && SYNC_SILO_PARAM_KEYS[silo]) await set(SYNC_SILO_PARAM_KEYS[silo], value !== false);
      if (fileBytes) await set(SYNC_FILE_BYTES_PARAM_KEY, fileBytes === 'description' ? 'description' : 'full');
      if (kringId) {
        const cur = parseKringenOff(agent?.getParamValue?.(SYNC_KRINGEN_OFF_PARAM_KEY));
        if (on === false) cur.add(kringId); else cur.delete(kringId);
        await set(SYNC_KRINGEN_OFF_PARAM_KEY, serializeKringenOff(cur));
      }
    } catch { /* the section re-reads */ }
    setSyncTick((n) => n + 1);
  }, [agent, callSkill]);
  const toggleShareAddress = useCallback(async () => {
    const next = !(shareNknAddress !== false);
    try { await callSkill('params', 'set-param', { key: SHARE_NKN_ADDRESS_PARAM_KEY, value: next }); } catch { /* the row re-reads */ }
    setHistoryTick((n) => n + 1);
  }, [callSkill, shareNknAddress]);

  // Message cleanup (web parity) — the conversation is the RECORD and never expires by policy; deleting
  // old messages is the user's own explicit act, confirmed through the platform dialog. The result line
  // reports the real count from the log itself.
  const [cleanupDays, setCleanupDays] = useState(RETENTION_CHOICES_DAYS[RETENTION_CHOICES_DAYS.length - 1]);
  const [cleanupResult, setCleanupResult] = useState(null);
  const runCleanup = useCallback(() => {
    const days = normalizeRetentionDays(cleanupDays);
    Alert.alert(
      t('circle.mydata.cleanup_button', { days }),
      t('circle.mydata.cleanup_confirm'),
      [
        { text: t('circle.confirm.cancel'), style: 'cancel' },
        {
          text: t('circle.mydata.cleanup'),
          style: 'destructive',
          onPress: () => {
            let count = 0;
            try { count = eventLog?.purgeConversation?.({ olderThanMs: daysToMs(days) }) ?? 0; } catch { count = 0; }
            setCleanupResult(count);
          },
        },
      ],
    );
  }, [cleanupDays, eventLog, t]);

  useEffect(() => { getNativePushState().then(setPush).catch(() => {}); }, []);
  const toggleNativePush = useCallback(async () => {
    if (push.granted) await disableNativePush({ callSkill });
    else await enableNativePush({ callSkill });
    setPush(await getNativePushState());
  }, [push.granted, callSkill]);

  // "Make this device my primary contact address" (sync-policy §12): announce this device's address in every
  // circle with the primary flag, so others deliver here first. Said back with the count that took it.
  const makePrimary = useCallback(async () => {
    const r = await makeThisDevicePrimary({ agent: agent ?? { callSkill }, personas: selvesOn }).catch(() => ({ circles: 0, announced: 0, failed: [] }));
    const w = makePrimaryResultWords(r);
    Alert.alert(t('circle.mydata.make_primary'), t(w.key, w.params));
  }, [agent, callSkill, selvesOn]);
  const revealMnemonic = useCallback(async () => {
    // The OWNER-ROOT phrase (host `revealOwnerPhrase`, step 1b) — re-derives every
    // profile incl. the feedback pseudonym. Was pinboard `getMnemonicOnce` (wrong seed).
    // The op asks the phone's own lock first (the OS prompt); a refusal is said and the words stay hidden.
    let res = null;
    try { res = await callSkill('household', 'revealOwnerPhrase', {}); } catch { res = null; }
    const said = revealSaid(res);
    if (said.refusedKey) { Alert.alert(t(said.refusedKey)); return; }
    setMnemonic({ words: said.words, noLockKey: said.noLockKey });
  }, [callSkill]);

  const load = useCallback(async () => {
    if (typeof callSkill !== 'function') return;
    const [loc, status, priv, met, profProps, session] = await Promise.all([
      callSkill('pinboard', 'getDataLocation', {}).catch(() => null),
      callSkill('pinboard', 'podSignInStatus', {}).catch(() => null),
      callSkill('pinboard', 'getPrivacyNotice', { lang: lang() }).catch(() => null),
      callSkill('pinboard', 'getMetrics', {}).catch(() => null),
      callSkill('agents', 'getProfileProperties', { id: 'default' }).catch(() => null),
      // The live pod session, through the waist. `whoami` reports it from the same podAuth this screen
      // used to read directly — one implementation, and the op is the only thing that knows the
      // substrate. It survives access-token expiry the way the raw read did, because the op falls back
      // to the raw session info itself.
      callSkill('basis', 'whoami', {}).catch(() => null),
    ]);
    setSession(session ?? null);
    setDataLocation(loc ?? {});
    setPodStatus(status ?? {});
    setPrivacy(Array.isArray(priv?.sections) ? priv.sections : []);
    setMetrics((met?.snapshot && typeof met.snapshot === 'object') ? met.snapshot : {});
    // The enrolled-devices list (add-a-device bookkeeping) — one row per registry delegation.
    setDevices(Object.values(deviceDelegationsOf({ properties: profProps?.properties ?? {} }))
      .map((d) => ({ deviceId: d.deviceId, label: d.label ?? null, revoked: d.revoked === true })));
    // the nodes this person claimed (their own list; each node keeps its owner itself)
    setCompanions(Object.values(ownedNodesOf({ properties: profProps?.properties ?? {} }))
      .map((n) => ({ node: n.address, short: n.label || `${n.address.slice(0, 8)}…` })));
    setCompanionsPending(pendingRevokeLine({ properties: profProps?.properties ?? {} }, t));
    // The paired views. A read, never an authority: the grants live in the agent's durable
    // registry and the acting door reads THAT, so a stale list can only look stale.
    const conns = await callSkill('household', 'listSurfaceGrants', {}).catch(() => null);
    setConnections(Array.isArray(conns?.surfaces) ? conns.surfaces : []);
  }, [callSkill]);

  useEffect(() => { load(); }, [load]);

  // Both acts go through the waist: the op owns podAuth, the screen owns the button. `signin` reports a
  // refusal as `{ok:false,error}` rather than throwing, so raise it as an error here and the retry below
  // keeps working on the message the way it always did.
  const runSignIn = useCallback(async () => {
    const r = await callSkill('basis', 'signin', issuer.trim() ? { issuer: issuer.trim() } : {});
    // the op's own refusal is painted by the shared act strip (actState.js); the screen does not say it a second time
    if (r && r.ok === false) throw Object.assign(new Error(r.error ?? 'sign-in failed'), { code: r.code, saidByStrip: true });
    return r;
  }, [callSkill, issuer]);

  const doSignIn = useCallback(async () => {
    if (typeof callSkill !== 'function') return;
    setSignInErr(''); setSigningIn(true);
    try { await runSignIn(); }
    catch (e) {
      // DCR/discovery race: the client_id (re)registers async on mount + after a stale-client purge; a tap
      // during that window throws CLIENT_ID_PENDING/DISCOVERY_PENDING ("registration not yet complete").
      // Wait briefly + retry once instead of surfacing the transient error.
      const msg = e?.message ?? String(e);
      if (['CLIENT_ID_PENDING', 'DISCOVERY_PENDING', 'REQUEST_PENDING'].includes(e?.code) || /not yet complete/i.test(msg)) {
        await new Promise((r) => setTimeout(r, 1500));
        try { await runSignIn(); }
        catch (e2) { if (!e2?.saidByStrip) setSignInErr(e2?.message ?? String(e2)); }
      } else if (!e?.saidByStrip) { setSignInErr(msg); }
    }
    finally { setSigningIn(false); }
    load().catch(() => {});   // refresh pod status separately — its failure must not look like a sign-in error
  }, [callSkill, runSignIn, load]);
  const doSignOut = useCallback(async () => {
    if (typeof callSkill !== 'function') return;
    try { await callSkill('basis', 'signout', {}); await load(); } catch { /* best-effort */ }
  }, [callSkill, load]);

  // Signed in · the sign-in has expired · signed out, from the session's own answer through the waist (`whoami`, which on
  // the phone reads canAuthenticate(): a valid access token or a refresh token that can renew it), never from a stored
  // webid alone. One choice both shells paint: src/v2/podStatusLine.js.
  const podCapable = session?.ok !== false;
  const podLine = podCapable && session
    ? podStatusLine({ signedIn: session.signedIn, webid: session.webid })
    : podStatusLine({ signedIn: podStatus.signedIn, webid: podStatus.webid });
  const podSignedIn = podLine.state === 'signed-in';
  const relay = [dataLocation.relayOperator, dataLocation.relayUrl].filter(Boolean).join(' · ');
  const usage = Object.entries(metrics || {});

  // The sections that live under the gear (Instellingen), one painter per declared id. Painted ONLY on a settings
  // group's screen (`only`, in the manifest's order); the old page paints none of them. Web: circleMyData.js.
  const painters = {
    'theme': () => (
      <>
        {/* Display theme (systeem / licht / donker) — a mono pill segmented control,
            mirror of web's Mij toggle + onderling.org's header toggle. Reuses the
            shared circle.mydata.theme(_system/_light/_dark) keys; switches live. */}
        <Section title={t('circle.mydata.theme')}>
          <View style={styles.themeToggle} accessibilityLabel={t('circle.mydata.theme')} testID="mydata-theme-toggle">
            {['system', 'light', 'dark'].map((opt) => (
              <Pressable
                key={opt}
                accessibilityRole="button"
                accessibilityState={{ selected: opt === themePref }}
                style={[styles.themeBtn, opt === themePref && styles.themeBtnActive]}
                onPress={() => setThemePref(opt)}
                testID={`mydata-theme-${opt}`}
              >
                <Text style={[styles.themeBtnText, opt === themePref && styles.themeBtnTextActive]}>
                  {t(`circle.mydata.theme_${opt}`)}
                </Text>
              </Pressable>
            ))}
          </View>
        </Section>
      </>
    ),
    'language': () => (
      <>
        {/* global app language (NL/EN) — a user preference, applies app-wide (web≡mobile). */}
        <Section title={t('circle.mydata.language')}>
          {['nl', 'en'].map((lg) => (
            <Pressable
              key={lg}
              style={[styles.action, lg === lang() && styles.actionActive]}
              onPress={() => {
                setLang(lg);   // the pre-boot cache — i18n initialises before the agent exists
                // …and the register, which is the authority. Without this the choice reverts the moment
                // something reconciles from the register, the same way the relay setting did.
                callSkill?.('params', 'set-param', { key: 'app.lang', value: lg })?.catch?.(() => {});
              }}
              testID={`mydata-lang-${lg}`}
            >
              <Text style={[styles.actionLabel, lg === lang() && styles.actionActiveLabel]}>{lg.toUpperCase()}</Text>
            </Pressable>
          ))}
        </Section>
      </>
    ),
    'start-screen': () => (
      <>
        {/* Where the app opens on this device — the start-screen setting (startScreen.js), written through set-param like
            every setting. Web parity: circleMyData.js. Omitted without an agent. */}
        {agent && typeof agent.getParamValue === 'function' ? (
          <Section title={t('circle.mydata.start_title')}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {START_SCREEN_CHOICES.map((c) => {
                const on = (agent.getParamValue('home.startScreen') ?? 'vandaag') === c.value;
                return (
                  <Pressable key={c.value} style={[styles.action, on && { borderColor: theme.color.ink }]} testID={`mydata-start-${c.value}`}
                    accessibilityState={{ selected: on }}
                    onPress={async () => {
                      try { await callSkill('params', 'set-param', { key: 'home.startScreen', value: c.value }); } catch { /* the row re-reads the truth */ }
                      setHistoryTick((n) => n + 1);
                    }}>
                    <Text style={styles.actionLabel}>{t(c.labelKey)}</Text>
                  </Pressable>
                );
              })}
            </View>
          </Section>
        ) : null}
      </>
    ),
    // only for a person with a bot that acts (a contact bot other than Help): the launcher reads it (showsBotActionsSetting)
    'plus-middle': () => (
      <>
        {/* Which round button sits on the docked "+"'s own spot (the `plus.middle` setting, shared plusDial.js), or none:
            then a second tap closes it. Written through set-param like every setting. Web parity: circleMyData.js. */}
        {agent && typeof agent.getParamValue === 'function' ? (
          <Section title={t('circle.params.key.plus_middle')}>
            <Text style={styles.relayHint}>{t('circle.plus.middle_hint')}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {PLUS_MIDDLE_CHOICES.map((c) => {
                const on = (plusDialFor(basisManifest, { middle: agent.getParamValue(PLUS_MIDDLE_KEY), renderer: renderMobile }).middle?.id ?? PLUS_MIDDLE_NONE) === c.value;
                return (
                  <Pressable key={c.value} style={[styles.action, on && { borderColor: theme.color.ink }]} testID={`mydata-plus-middle-${c.value}`}
                    accessibilityState={{ selected: on }}
                    onPress={async () => {
                      try { await callSkill('params', 'set-param', { key: PLUS_MIDDLE_KEY, value: c.value }); } catch { /* the row re-reads the truth */ }
                      setHistoryTick((n) => n + 1);
                    }}>
                    <Text style={styles.actionLabel}>{t(c.labelKey)}</Text>
                  </Pressable>
                );
              })}
            </View>
          </Section>
        ) : null}
      </>
    ),
    'bot-actions': () => (showBotActions ? (
      <>
        <Section title={t('circle.mydata.surface_pref')}>
          {['inline', 'screen', 'chat'].map((opt) => (
            <Pressable
              key={opt}
              style={[styles.action, opt === surfacePref && styles.actionActive]}
              onPress={() => setPref(opt)}
              testID={`mydata-pref-${opt}`}
            >
              <Text style={[styles.actionLabel, opt === surfacePref && styles.actionActiveLabel]}>
                {t(`circle.mydata.surface_pref_${opt}`)}
              </Text>
            </Pressable>
          ))}
          {/* S6.D — when "chat" is chosen, show whether AI is enriching it here. */}
          {surfacePref === 'chat' && chatAi?.reason ? (
            <Text style={styles.privacyBody}>
              {chatAi.enriched ? '✨ ' : ''}{t(`circle.mydata.${CHAT_AI_KEY[chatAi.reason] ?? 'chat_ai_no_provider'}`)}
            </Text>
          ) : null}
        </Section>
      </>
    ) : null),
    'week-overview': () => (
      <>
        {weekOn !== undefined ? (
          <Section title={t('circle.profile.week_switch')}>
            <View style={styles.switchRow}>
              <Text style={styles.switchLabel}>{t(weekOn ? 'circle.profile.week_on' : 'circle.profile.week_off')}</Text>
              <Switch /* sets: store:person-clock — your own week overview */ testID="profile-week-toggle" value={weekOn === true} disabled={weekOn === null} onValueChange={() => toggleWeek()} />
            </View>
          </Section>
        ) : null}

      </>
    ),
    'notifications': () => (
      <>
        <Section title={t('circle.mydata.notifications')}>
          <Text style={styles.privacyBody}>
            {!push.supported ? t('circle.mydata.notif_unsupported')
              : push.granted ? t('circle.mydata.notif_on') : t('circle.mydata.notif_off')}
          </Text>
          {/* J-CS10 — the trade is made by turning this ON, so it is stated HERE, above the button, in
              both states: someone reviewing their settings should be able to see what having it on means.
              Three lines on purpose — the cost, what is still not learned (a bare "affects your privacy"
              invites imagining worse than the truth), and the escape. Deliberately not framed as a
              warning: most people should turn notifications on. → docs/decisions.md 2026-07-29 */}
          {push.supported ? (
            <>
              <Text style={styles.privacyBody} testID="mydata-notif-privacy">{t('circle.mydata.notif_privacy')}</Text>
              <Text style={styles.privacyBody}>{t('circle.mydata.notif_privacy_not')}</Text>
              <Text style={styles.privacyBody}>{t('circle.mydata.notif_privacy_escape')}</Text>
            </>
          ) : null}
          {push.supported ? (
            <View style={styles.switchRow}>
              <Text style={styles.switchLabel}>{push.granted ? t('circle.mydata.notif_disable') : t('circle.mydata.notif_enable')}</Text>
              <Switch /* sets: device:push — this phone's push permission */ testID="mydata-notif-toggle" value={push.granted === true} onValueChange={() => toggleNativePush()} />
            </View>
          ) : null}
        </Section>
      </>
    ),
    'assistant': () => (
      <>
        {typeof onSaveUserLlm === 'function' && (
          <Section title={t('circle.userLlm.title')}>
            <UserLlmSettings current={userLlm || {}} onSave={onSaveUserLlm} validate={validateUserLlm} />
          </Section>
        )}
      </>
    ),
    'connection-points': () => (
      <>
        {typeof doors.points === 'function' ? (
          <Section title={t('circle.nearbyScreen.points_open')}>
            <Pressable style={styles.doorRow} onPress={doors.points} accessibilityRole="button" testID="settings-door-points">
              <Text style={styles.doorText}>{t('circle.nearbyScreen.points_open')}</Text>
              <Text style={styles.doorArrow}>→</Text>
            </Pressable>
          </Section>
        ) : null}
      </>
    ),
    'delivery': () => (
      <>
        <Section title={t('circle.nearbyScreen.delivery_section')}>
          {/* Delivery (2026-07-28). Both lines say what HAPPENS, not which switch is where — and nothing
              tells you what others see about your receipt setting, because nothing in the model reveals it.
              A "they cannot tell" reassurance here would be the first place that leaked. */}
          <Text style={styles.relayHint} testID="delivery-receipts-state">
            {t(delivery.sendReceipts
              ? 'circle.nearbyScreen.delivery_receipts_on'
              : 'circle.nearbyScreen.delivery_receipts_off')}
          </Text>
          <Pressable
            style={styles.relaySave}
            onPress={() => toggleDelivery({ sendReceipts: !delivery.sendReceipts })}
            testID="delivery-receipts-toggle"
          >
            <Text style={styles.relaySaveText}>
              {t(delivery.sendReceipts
                ? 'circle.nearbyScreen.delivery_receipts_toggle_on'
                : 'circle.nearbyScreen.delivery_receipts_toggle_off')}
            </Text>
          </Pressable>

          <Text style={styles.relayHint} testID="delivery-fallback-state">
            {t(delivery.allowFallback
              ? 'circle.nearbyScreen.delivery_fallback_on'
              : 'circle.nearbyScreen.delivery_fallback_off')}
          </Text>
          {/* The cost rides WITH the option to enable it — never the fix alone. */}
          <Text style={styles.relayHint}>{t('circle.nearbyScreen.delivery_fallback_cost')}</Text>
          {/* The toggle is GONE until the stored setting reaches the send path (2026-08-02) — it wrote a
              preference nothing read, so both states behaved identically. A control that changes nothing is a
              stronger false claim than the sentence above it. web ≡ mobile: circleMyData.js does the same. */}
          <Text style={styles.relayHint} testID="delivery-fallback-note">
            {t('circle.nearbyScreen.delivery_fallback_note')}
          </Text>
        </Section>
      </>
    ),
    'address-sharing': () => (
      <>
        {/* J-CS8 — the global-address publication lock, with its cost stated alongside (web parity). */}
        {shareNknAddress != null ? (
          <Section title={t('circle.mydata.address_sharing')}>
            <Text style={styles.privacyBody}>
              {t(shareNknAddress ? 'circle.mydata.address_sharing_on' : 'circle.mydata.address_sharing_off')}
            </Text>
            <Text style={styles.privacyBody}>{t('circle.mydata.address_sharing_cost')}</Text>
            <View style={styles.switchRow}>
              <Text style={styles.switchLabel}>
                {t(shareNknAddress ? 'circle.mydata.address_sharing_toggle_on' : 'circle.mydata.address_sharing_toggle_off')}
              </Text>
              <Switch /* sets: param:privacy.shareNknAddress — your global address */ testID="address-sharing-toggle" value={shareNknAddress === true} onValueChange={() => toggleShareAddress()} />
            </View>
          </Section>
        ) : null}
      </>
    ),
    'relay': () => (
      <>
        <Section title={t('circle.mydata.relay')}>
          {relay ? <KV k={t('circle.mydata.relay')} v={relay} /> : null}

          {/* In-app relay setting — no-server cross-device sync, configurable without a rebuild. */}
          <View style={styles.relayEdit}>
            <ThemedTextInput
              style={styles.relayInput}
              value={relayInput}
              onChangeText={setRelayInput}
              placeholder={process.env.EXPO_PUBLIC_CIRCLE_RELAY_URL || RELAY_URL_PLACEHOLDER}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              testID="relay-input"
            />
            <Pressable style={styles.relaySave} onPress={saveRelay} testID="relay-save">
              <Text style={styles.relaySaveText}>{t('circle.mydata.relay_save')}</Text>
            </Pressable>
          </View>
          <ThemedTextInput
            style={[styles.relayInput, styles.relayCode]}
            value={relayCode}
            onChangeText={setRelayCode}
            placeholder={t('circle.mydata.relay_code_placeholder')}
            autoCapitalize="none"
            autoCorrect={false}
            secureTextEntry
            testID="relay-code"
          />
          {agent?.relayCodes?.has?.(relayInput.trim()) ? <Text style={styles.relayHint}>{t('circle.mydata.relay_code_kept')}</Text> : null}
          {relayNote ? <Text style={styles.relayNote}>{relayNote}</Text> : null}
          <Text style={styles.relayHint}>{t('circle.mydata.relay_hint')}</Text>
        </Section>
      </>
    ),
    'device-keeps': () => (
      <>
        {/* What this device keeps (sync-policy §11, web parity): a device's own choice about itself; never on the wire. */}
        {syncSel ? (
          <Section title={t('circle.mydata.sync')}>
            <Text style={styles.privacyBody}>{t('circle.mydata.sync_intro')}</Text>
            {SYNC_SILOS.map((silo) => {
              const on = syncSel.siloOn(silo);
              return (
                <Pressable key={silo} onPress={() => setSync({ silo, value: !on })} accessibilityRole="checkbox" accessibilityState={{ checked: on }} style={styles.action} testID={`sync-silo-${silo}`}>
                  <Text style={styles.actionLabel}>{`${on ? '☑' : '☐'} ${t(`circle.mydata.sync_silo_${silo}`)}`}</Text>
                </Pressable>
              );
            })}
            <Pressable onPress={() => setSync({ fileBytes: syncSel.fileBytes() === 'full' ? 'description' : 'full' })} accessibilityRole="button" style={styles.action} testID="sync-files-mode">
              <Text style={styles.actionLabel}>{`${t('circle.mydata.sync_files')}: ${t(`circle.mydata.sync_files_${syncSel.fileBytes()}`)}`}</Text>
            </Pressable>
            <Text style={styles.privacyBody}>{t('circle.mydata.sync_kringen')}</Text>
            {circlesForConnections.length === 0 ? <Text style={styles.privacyBody}>{t('circle.mydata.sync_kringen_none')}</Text> : null}
            {circlesForConnections.map((k) => {
              const on = syncSel.kringOn(k.id);
              return (
                <Pressable key={k.id} onPress={() => setSync({ kringId: k.id, on: !on })} accessibilityRole="checkbox" accessibilityState={{ checked: on }} style={styles.action} testID={`sync-kring-${k.id}`}>
                  <Text style={styles.actionLabel}>{`${on ? '☑' : '☐'} ${k.name}`}</Text>
                </Pressable>
              );
            })}
          </Section>
        ) : null}
      </>
    ),
    'history-mirror': () => (
      <>
        {/* The personal history mirror — live health from the agent; the toggle flips the
            history.mirror register param through the one kind-gated write (the agent starts/stops
            the sink LIVE). Web parity: circleMyData.js's history section. Omitted without an agent. */}
        {agent && typeof agent.historyMirrorStatus === 'function' ? (() => {
          const on = agent.getParamValue?.('history.mirror') === true;
          const hs = agent.historyMirrorStatus();
          const line = historyStatusLine({ enabled: on, status: hs, needsSignIn: podLine.state === 'expired' });
          const stateLine = t(line.key, line.vars);
          return (
            <Section title={t('circle.mydata.history')}>
              <Text style={styles.privacyBody} testID="mydata-history-status">{stateLine}</Text>
              <Text style={styles.privacyBody}>{t('circle.mydata.history_what')}</Text>
              <Pressable style={styles.action} testID="mydata-history-toggle"
                onPress={async () => {
                  try { await callSkill('params', 'set-param', { key: 'history.mirror', value: !on }); } catch { /* the row re-reads the truth */ }
                  setTimeout(() => setHistoryTick((n) => n + 1), 400);
                  setHistoryTick((n) => n + 1);
                }}>
                <Text style={styles.actionLabel}>{on ? t('circle.mydata.history_disable') : t('circle.mydata.history_enable')}</Text>
              </Pressable>
              {/* the member lists on the pod too, so a restore brings them back (web twin: circleMyData.js podMemberLists) */}
              {(() => {
                const lists = agent.getParamValue?.(POD_MEMBER_LISTS_PARAM_KEY) === true;
                return (
                  <Pressable style={styles.action} testID="mydata-pod-member-lists" accessibilityRole="checkbox" accessibilityState={{ checked: lists }}
                    onPress={async () => {
                      try { await callSkill('params', 'set-param', { key: POD_MEMBER_LISTS_PARAM_KEY, value: !lists }); } catch { /* the row re-reads the truth */ }
                      setHistoryTick((n) => n + 1);
                    }}>
                    <Text style={styles.actionLabel}>{`${lists ? '☑' : '☐'} ${t('circle.mydata.pod_member_lists')}`}</Text>
                  </Pressable>
                );
              })()}
              {typeof agent.exportHistoryArchive === 'function' ? (
                <Pressable style={styles.action} testID="mydata-history-export"
                  onPress={async () => {
                    try {
                      const json = await agent.exportHistoryArchive();
                      await Share.share({ message: json, title: 'onderling-geschiedenis.json' });
                    } catch { /* dismissed or no share target — nothing to report */ }
                  }}>
                  <Text style={styles.actionLabel}>{t('circle.mydata.history_export')}</Text>
                </Pressable>
              ) : null}
            </Section>
          );
        })() : null}
      </>
    ),
    'own-actions': () => {
      // the record of what you do in the app, this device only (ledger L203; web twin: circleMyData.js own-actions)
      if (!agent || typeof agent.ownActionRows !== 'function') return null;
      const on = agent.getParamValue?.(OWN_RECORD_KEY) !== false;
      const count = agent.ownActionRows().length;
      const lines = ownActionsLines({ on, count, t });
      return (
        <Section title={t('circle.params.key.ownActions_record')}>
          <Text style={styles.privacyBody}>{t('circle.mydata.own_actions_note')}</Text>
          <Pressable style={styles.action} testID="mydata-own-actions-toggle"
            onPress={async () => {
              try { await callSkill('params', 'set-param', { key: OWN_RECORD_KEY, value: !on }); } catch { /* the row re-reads the truth */ }
              setOwnTick((n) => n + 1);
            }}>
            <Text style={styles.actionLabel}>{on ? t('circle.mydata.history_disable') : t('circle.mydata.history_enable')}</Text>
          </Pressable>
          {lines.off ? <Text style={styles.privacyBody} testID="mydata-own-actions-off">{lines.off}</Text> : null}
          <Text style={styles.privacyBody} testID="mydata-own-actions-count">{ownWiped != null ? t('circle.mydata.own_actions_wiped', { n: ownWiped }) : lines.count}</Text>
          {count ? (
            <>
              <Pressable style={styles.action} testID="mydata-own-actions-export"
                onPress={async () => {
                  try { await Share.share({ message: agent.exportOwnActions(), title: 'onderling-handelingen.json' }); } catch { /* dismissed */ }
                }}>
                <Text style={styles.actionLabel}>{t('circle.mydata.own_actions_export')}</Text>
              </Pressable>
              <Pressable style={styles.action} testID="mydata-own-actions-wipe"
                onPress={() => {
                  // two taps, as on web: the first says it cannot be undone
                  if (!ownWipeArmed) { setOwnWipeArmed(true); return; }
                  const n = agent.wipeOwnActions?.() ?? 0;
                  setOwnWipeArmed(false); setOwnWiped(n); setOwnTick((x) => x + 1);
                }}>
                <Text style={styles.actionLabel}>{ownWipeArmed ? t('circle.mydata.own_actions_wipe_confirm') : t('circle.mydata.own_actions_wipe')}</Text>
              </Pressable>
            </>
          ) : null}
        </Section>
      );
    },
    'message-cleanup': () => (
      <>
        {/* Message cleanup (web parity) — the record never expires by policy; this is the explicit,
            confirmed deletion. The note says what is NOT touched: decisions/reports compact into a
            counted summary rather than disappearing. */}
        <Section title={t('circle.mydata.cleanup')}>
          <View style={styles.retentionRow}>
            {RETENTION_CHOICES_DAYS.map((days) => (
              <Pressable
                key={days}
                onPress={() => { setCleanupDays(days); setCleanupResult(null); }}
                accessibilityRole="button"
                accessibilityState={{ selected: days === cleanupDays }}
                style={[styles.retentionChoice, days === cleanupDays && styles.retentionChoiceOn]}
                testID={`cleanup-${days}`}
              >
                <Text style={[styles.retentionChoiceText, days === cleanupDays && styles.retentionChoiceTextOn]}>
                  {t('circle.mydata.cleanup_older_than', { days })}
                </Text>
              </Pressable>
            ))}
          </View>
          <Pressable onPress={runCleanup} accessibilityRole="button" style={styles.action} testID="cleanup-run">
            <Text style={styles.actionLabel}>{t('circle.mydata.cleanup_button', { days: cleanupDays })}</Text>
          </Pressable>
          {cleanupResult != null ? (
            <Text style={styles.privacyBody}>{t('circle.mydata.cleanup_done', { count: cleanupResult })}</Text>
          ) : null}
          <Text style={styles.privacyBody}>{t('circle.mydata.cleanup_note')}</Text>
        </Section>
      </>
    ),
    'privacy': () => (
      <>
        {privacy.length > 0 && (
          <Section title={t('circle.mydata.privacy')}>
            {privacy.map((s, i) => (
              <View key={s.key ?? i} style={styles.privacy}>
                <Text style={styles.privacyTitle}>{s.title}</Text>
                <Text style={styles.privacyBody}>{s.body}</Text>
              </View>
            ))}
          </Section>
        )}
      </>
    ),
    'usage': () => (
      <>
        {usage.length > 0 && (
          <Section title={t('circle.mydata.usage')}>
            {usage.map(([k, v]) => <KV key={k} k={k} v={typeof v === 'object' ? JSON.stringify(v) : String(v)} />)}
          </Section>
        )}
      </>
    ),
    'frequent': () => (
      <>
        {/* what you use most — counted on this device only (web twin: data-section frequent) */}
        <Section title={t('circle.mydata.frequent')}>
          <Text style={styles.privacyBody} testID="mydata-frequent">{t('circle.mydata.frequent_note')}</Text>
          {frequent.length ? frequent.map((r) => <KV key={r.circleId} k={r.name} v={r.items.map((i) => `${i.label} ${i.count}`).join(' · ')} />)
            : <Text style={styles.privacyBody}>{t('circle.mydata.frequent_none')}</Text>}
          {frequent.length && onClearFrequent ? <Btn label={t('circle.mydata.frequent_clear')} onPress={onClearFrequent} testID="mydata-frequent-clear" /> : null}
        </Section>
      </>
    ),
    'devices': () => (
      <>
        {/* Enrolled devices (add-a-device): one row per registry delegation; tombstones struck,
            no door. The revoke button opens the phrase-proven ceremony for that device. */}
        {devices.length > 0 && (
          <Section title={t('circle.mydata.devices')}>
            {/* without the recovery seal this device carries nothing of the person's own scope to the others */}
            {agent?.hasRecoverySeal?.() === false ? (
              <Text style={styles.privacyBody} testID="mydata-devices-needs-phrase">{t('circle.mydata.devices_needs_phrase')}</Text>
            ) : null}
            {devices.map((d) => (
              <View key={d.deviceId} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 4 }}>
                <Text style={[styles.privacyBody, d.revoked && { textDecorationLine: 'line-through' }]}>
                  {deviceListWords(d, { thisDeviceId: agent?.myDeviceId?.() ?? null, deviceName: Constants.deviceName ?? null, t })}
                </Text>
                {!d.revoked && (
                  <Pressable onPress={() => setRevokeTarget(d.deviceId)} testID={`mydata-revoke-${d.deviceId}`}>
                    <Text style={styles.actionMutedLabel}>{t('circle.revoke.title')}</Text>
                  </Pressable>
                )}
              </View>
            ))}
          </Section>
        )}
      </>
    ),
    'agents': () => (
      <>
        {/* MY AGENTS — the nodes this person owns, and what another agent (their household bot) may do there: "give
            access" asks the node what it can give, then who (a contact — a bot linked above is one) and the ticks. Web
            parity: circleMyData.js. */}
        {companions.length > 0 && (
          <Section title={t('circle.companionGrant.nodes')}>
            {companionsPending ? <Text style={styles.privacyBody} testID="mydata-companion-pending">{companionsPending}</Text> : null}
            {companions.map((c) => {
              const open = grant?.node === c.node ? grant : null;
              const picker = open?.picker ?? null;
              return (
                <View key={c.node} style={{ paddingVertical: 4 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={styles.privacyBody}>{t('circle.companionGrant.node_row', { short: c.short })}</Text>
                    <Pressable
                      testID={`mydata-companion-give-${c.node.slice(0, 8)}`}
                      onPress={async () => {
                        setGrant({ node: c.node, picker: null, to: null, picked: [], line: null });
                        const p = await loadCompanionGrantPicker({ callSkill, node: c.node, t });
                        setGrant({ node: c.node, picker: p, to: p.ok ? (p.targets[0]?.key ?? null) : null, picked: [], line: null });
                      }}
                    >
                      <Text style={styles.actionMutedLabel}>{t('circle.companionGrant.give')}</Text>
                    </Pressable>
                  </View>
                  {/* who holds a grant here — asked of the node, one line each: "<who> — mag: … · intrekken" */}
                  {holders[c.node]?.said ? <Text style={styles.privacyBody}>{holders[c.node].said}</Text> : null}
                  {holders[c.node] && !holders[c.node].ok && <Text style={styles.privacyBody}>{holders[c.node].message}</Text>}
                  {(holders[c.node]?.rows ?? []).map((h) => (
                    <View key={h.to} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 2 }}>
                      <Text style={[styles.privacyBody, { flex: 1, paddingRight: 8 }]}>{`${h.label} — ${h.may}`}</Text>
                      <Pressable
                        testID={`mydata-companion-revoke-${h.to.slice(0, 8)}`}
                        onPress={async () => {
                          const r = await callSkill('household', 'revokeCompanionGrant', { node: c.node, to: h.to }).catch(() => null);
                          loadHolders(c.node, companionRevokeText(r, t));
                        }}
                      >
                        <Text style={styles.actionMutedLabel}>{t('circle.companionGrant.revoke')}</Text>
                      </Pressable>
                    </View>
                  ))}
                  {open && !picker && <Text style={styles.privacyBody}>{t('circle.companionGrant.loading')}</Text>}
                  {open && open.line && <Text style={styles.privacyBody} testID="mydata-companion-line">{open.line}</Text>}
                  {open && picker && !open.line && !picker.ok && <Text style={styles.privacyBody}>{picker.message}</Text>}
                  {open && picker?.ok && !open.line && picker.targets.length === 0 && (
                    <Text style={styles.privacyBody}>{t('circle.companionGrant.to_none')}</Text>
                  )}
                  {open && picker?.ok && !open.line && picker.targets.length > 0 && (
                    <View>
                      <Text style={[styles.privacyBody, { fontWeight: '600', marginTop: 6 }]}>{t('circle.companionGrant.to_label')}</Text>
                      {picker.targets.map((tg) => (
                        <Pressable key={tg.key} testID={`mydata-companion-to-${tg.key.slice(0, 8)}`} onPress={() => setGrant({ ...open, to: tg.key })}>
                          <Text style={styles.privacyBody}>{(open.to === tg.key ? '◉ ' : '○ ') + tg.label}</Text>
                        </Pressable>
                      ))}
                      <Text style={[styles.privacyBody, { fontWeight: '600', marginTop: 6 }]}>{t('circle.companionGrant.may_do')}</Text>
                      {picker.choices.map((ch) => (
                        <Pressable
                          key={ch.id}
                          testID={`mydata-companion-family-${ch.id}`}
                          onPress={() => setGrant({ ...open, picked: open.picked.includes(ch.id) ? open.picked.filter((x) => x !== ch.id) : [...open.picked, ch.id] })}
                        >
                          <Text style={styles.privacyBody}>{(open.picked.includes(ch.id) ? '☑ ' : '☐ ') + ch.label}</Text>
                        </Pressable>
                      ))}
                      <Pressable
                        testID="mydata-companion-confirm"
                        onPress={async () => {
                          if (!open.to || open.picked.length === 0) { setGrant({ ...open, note: t('circle.companionGrant.nothing_ticked') }); return; }
                          const r = await callSkill('household', 'grantCompanion', { node: c.node, to: open.to, families: open.picked }).catch(() => null);
                          setGrant({ ...open, line: companionGrantText(r, t) });
                          loadHolders(c.node);
                        }}
                      >
                        <Text style={styles.actionLabel}>{t('circle.companionGrant.confirm')}</Text>
                      </Pressable>
                      {open.note ? <Text style={styles.privacyBody}>{open.note}</Text> : null}
                    </View>
                  )}
                </View>
              );
            })}
          </Section>
        )}
      </>
    ),
    'connections': () => (
      <>
        {/* CONNECTIONS — screens that are yours, somewhere else. Beside the devices list because it
            answers the same question ("what else of mine is out there"); the two differ in what they
            can DO — a device holds your keys, a connection holds only the ticks you gave it. */}
        {connections.length > 0 && (
          <Section title={t('circle.mydata.connections')}>
            {connectionRows({ surfaces: connections }).map((c) => (
              <View key={c.viewPubKey} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', paddingVertical: 6 }}>
                <View style={{ flex: 1, paddingRight: 8 }}>
                  <Text style={styles.privacyBody}>{c.label || c.short}</Text>
                  <Text style={styles.privacyBody}>
                    {c.sees
                      ? t('circle.mydata.connection_sees', { what: [...c.sees.circles, ...(c.sees.device ? [t('circle.mydata.connection_device_section')] : [])].join(', ') })
                      /* NOT "0 onderdelen": a connection that cannot read is a real shape. */
                      : t('circle.mydata.connection_acts_only')}
                  </Text>
                  <Text style={styles.privacyBody}>{t('circle.mydata.connection_does', { count: c.opCount })}</Text>
                </View>
                <Pressable
                  testID={`mydata-unpair-${c.viewPubKey.slice(0, 8)}`}
                  onPress={async () => {
                    try { await callSkill('household', 'revokeSurface', { viewPubKey: c.viewPubKey }); } catch { /* the list re-reads */ }
                    load();
                  }}
                >
                  <Text style={styles.actionMutedLabel}>{t('circle.mydata.connection_unpair')}</Text>
                </Pressable>
              </View>
            ))}
          </Section>
        )}
      </>
    ),
    'connection-add': () => (
      <>
        {/* Pair a new one. Three steps, as on web: paste (or scan) what the other screen shows; pick, from three,
            the code that screen shows (the screen door: a planted offer yields a code you cannot find on your
            screen); and only THEN see what you are about to hand over — deciding before you can see the choices is
            not consent. Refusals name their own reason; a newer version is told to update, never guessed. The shared
            pairing is the only way from the offer to the grant (this screen never calls the op). */}
        <Section title={t('circle.mydata.connection_add')}>
          <ThemedTextInput
            testID="mydata-connection-offer"
            value={offerText}
            onChangeText={onOfferText}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder={t('circle.mydata.connection_offer_placeholder')}
            placeholderTextColor={theme.muted}
            style={styles.relayInput}
          />
          <Pressable testID="mydata-connection-scan" onPress={() => setScanOpen(true)} accessibilityRole="button">
            <Text style={styles.actionLabel}>{t('circle.mydata.connection_scan')}</Text>
          </Pressable>
          <QrScannerModal
            visible={scanOpen}
            onClose={() => setScanOpen(false)}
            forKind="screen"
            onResult={(res) => { if (res?.kind === 'screen' && typeof res.payload === 'string') onOfferText(res.payload); }}
            t={t}
          />
          {pairNote ? <Text style={styles.privacyBody} testID="mydata-connection-note">{pairNote}</Text> : null}
          {pairCodes ? (
            <View>
              {pairCodes.map((code) => (
                <Pressable key={code} testID={`mydata-connection-code-${code}`} onPress={() => onPickCode(code)} accessibilityRole="button">
                  <Text style={[styles.actionLabel, { fontFamily: 'monospace', letterSpacing: 3 }]}>{code}</Text>
                </Pressable>
              ))}
              <Pressable testID="mydata-connection-none" onPress={() => onPickCode('')} accessibilityRole="button">
                <Text style={styles.actionLabel}>{t('circle.mydata.connection_none_of_these')}</Text>
              </Pressable>
            </View>
          ) : null}
          {pairPicked ? (() => {
            const opChoices = connectionOpChoices({ manifests: manifestsForConnections });
            const sectionChoices = connectionSectionChoices({ circles: circlesForConnections });
            const toggle = (list, setList, id) => setList(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
            return (
              <View>
                {selfChoice.required ? (
                  <>
                    <Text style={[styles.privacyBody, { fontWeight: '600', marginTop: 6 }]}>{t('circle.mydata.connection_as_self')}</Text>
                    {selfChoice.options.map((o) => {
                      const chosen = (pickedSelf ?? selfChoice.preset) === o.id;
                      return (
                        <Pressable key={o.id} testID={`mydata-connection-self-${o.id}`} onPress={() => { setPickedSelf(o.id); setSelfMissing(false); }}>
                          <Text style={styles.privacyBody}>{(chosen ? '◉ ' : '○ ') + (o.id === 'default' ? (o.name || t('circle.persona_default_name')) : (o.name || o.id))}</Text>
                        </Pressable>
                      );
                    })}
                    {selfMissing ? <Text style={styles.privacyBody}>{t('circle.mydata.connection_pick_self')}</Text> : null}
                  </>
                ) : null}
                <Text style={[styles.privacyBody, { fontWeight: '600', marginTop: 6 }]}>{t('circle.mydata.connection_may_do')}</Text>
                <Text style={styles.privacyBody}>{t('circle.mydata.connection_circles_hold')}</Text>
                <Text style={styles.privacyBody}>{t('circle.mydata.connection_ceiling')}</Text>
                {connectionCeilingChoices().map((c) => (
                  <Pressable key={`ceiling-${c}`} testID={`mydata-ceiling-${c}`} onPress={() => setPickedCeiling(c)}>
                    <Text style={styles.privacyBody}>{(pickedCeiling === c ? '◉ ' : '○ ') + t(`circle.mydata.connection_ceiling_${c}`)}</Text>
                  </Pressable>
                ))}
                {opChoices.map((o) => {
                  // greyed with its one reason when the circles ticked leave it off (the door would refuse it)
                  const off = connectionOpOff(o, pickedSections);
                  return (
                    <Pressable key={o.id} testID={`mydata-op-${o.id}`} disabled={!!off} onPress={() => toggle(pickedOps, setPickedOps, o.id)}>
                      <Text style={[styles.privacyBody, off ? { opacity: 0.5 } : null]}>{(pickedOps.includes(o.id) && !off ? '☑ ' : '☐ ') + (o.label || o.id)}</Text>
                      {off ? <Text style={[styles.privacyBody, { opacity: 0.7 }]}>{t(off)}</Text> : null}
                      {!off && connectionAsksFirst(o, pickedCeiling) ? <Text style={[styles.privacyBody, { opacity: 0.7 }]}>{t('circle.mydata.connection_op_asks_first')}</Text> : null}
                    </Pressable>
                  );
                })}
                <Text style={[styles.privacyBody, { fontWeight: '600', marginTop: 6 }]}>{t('circle.mydata.connection_may_see')}</Text>
                {sectionChoices.map((sc) => (
                  <Pressable key={sc.id} testID={`mydata-section-${sc.id}`} onPress={() => toggle(pickedSections, setPickedSections, sc.id)}>
                    <Text style={styles.privacyBody}>
                      {(pickedSections.includes(sc.id) ? '☑ ' : '☐ ') + (sc.label || t(sc.kind === 'all-circles' ? 'circle.mydata.connection_all_circles' : 'circle.mydata.connection_device_section'))}
                    </Text>
                  </Pressable>
                ))}
                <Pressable
                  testID="mydata-connection-confirm"
                  onPress={async () => {
                    const persona = selfChoice.required ? (pickedSelf ?? selfChoice.preset) : null;
                    // no self chosen where one must be: say so, grant nothing
                    if (selfChoice.required && !persona) { setSelfMissing(true); return; }
                    const r = await screenPairing.grant({ ops: connectionGrantableOps(opChoices, pickedOps, pickedSections), sections: pickedSections, ceiling: pickedCeiling, persona });
                    if (!r.ok) { setPairNote(t(`circle.mydata.connection_offer_${r.reason}`)); if (r.reason === 'nothing-picked') return; }
                    else setPairNote(null);
                    setOfferText(''); setPairCodes(null); setPairPicked(false);
                    setPickedOps([]); setPickedSections([]); setPickedSelf(null); setPickedCeiling(ceilingOf(null));
                    load();
                  }}
                >
                  <Text style={styles.actionLabel}>{t('circle.mydata.connection_confirm')}</Text>
                </Pressable>
              </View>
            );
          })() : null}
        </Section>
      </>
    ),
    // ── Apparaten: the device acts, each a section of its own (the button says what it does) ──
    // Add-a-device: run the enroll ceremony ON THIS device (the phrase is typed here).
    'device-add': () => (
      <ActSection>
        <Pressable style={[styles.action, styles.actionMuted]} onPress={() => setWizard('enroll')} testID="mydata-enroll">
          <Text style={styles.actionMutedLabel}>{t('circle.mydata.enroll_device')}</Text>
        </Pressable>
      </ActSection>
    ),
    // The replace ceremony: after a restore, retire every other device in one act.
    'device-replace': () => (
      <ActSection>
        <Pressable style={[styles.action, styles.actionMuted]} onPress={() => setWizard('replace')} testID="mydata-replace">
          <Text style={styles.actionMutedLabel}>{t('circle.mydata.replace_device')}</Text>
        </Pressable>
      </ActSection>
    ),
    // The member's choice of which device others deliver to first — their primary contact address.
    'device-primary': () => (
      <ActSection>
        <Pressable style={[styles.action, styles.actionMuted]} onPress={makePrimary} testID="mydata-make-primary">
          <Text style={styles.actionMutedLabel}>{t('circle.mydata.make_primary')}</Text>
        </Pressable>
      </ActSection>
    ),
    // A companion node of your own: claim it with the line it prints in its log.
    'companion-claim': () => (
      <ActSection>
        <Pressable style={[styles.action, styles.actionMuted]} onPress={() => setWizard('claim-companion')} testID="mydata-claim-companion">
          <Text style={styles.actionMutedLabel}>{t('circle.companionClaim.button')}</Text>
        </Pressable>
      </ActSection>
    ),
    // A household bot's `/koppel` link, pasted: link this person's Basis identity to their row there.
    'bot-link': () => (agent?.identityLinks ? (
      <ActSection>
        <Pressable style={[styles.action, styles.actionMuted]} onPress={() => setBotLink(botLink ? null : { text: '', view: null, made: null, linked: false })} testID="mydata-link-bot">
          <Text style={styles.actionMutedLabel}>{t('circle.identityLink.open')}</Text>
        </Pressable>
        {botLink ? (
          <View testID="mydata-link-bot-panel" style={{ paddingVertical: 4 }}>
            {!botLink.view?.bot?.ok ? (
              <View>
                <Text style={styles.privacyBody}>{t('circle.identityLink.paste_link')}</Text>
                <ThemedTextInput
                  style={styles.relayInput}
                  value={botLink.text}
                  onChangeText={(text) => setBotLink({ text, view: text.trim() ? agent.identityLinks.view(text.trim()) : null, made: null, linked: false })}
                  autoCapitalize="none"
                  autoCorrect={false}
                  testID="mydata-link-bot-input"
                />
                {botLink.text.trim() && botLink.view && !botLink.view.bot.ok ? <Text style={styles.privacyBody}>{t('circle.identityLink.not_a_link')}</Text> : null}
              </View>
            ) : null}
            {botLink.view?.bot?.ok && !botLink.made ? (
              <View>
                <Text style={styles.privacyBody}>{t('circle.identityLink.which_bot', { bot: botLink.view.label })}</Text>
                <Text style={styles.privacyBody}>{t('circle.identityLink.means')}</Text>
                <Pressable
                  style={styles.action}
                  testID="mydata-link-bot-make"
                  onPress={async () => {
                    const made = await botLink.view.offer().catch(() => ({ ok: false }));
                    setBotLink((b) => ({ ...b, made }));
                  }}
                >
                  <Text style={styles.actionLabel}>{t('circle.identityLink.make')}</Text>
                </Pressable>
              </View>
            ) : null}
            {botLink.made && !botLink.made.ok ? <Text style={styles.privacyBody}>{t('circle.identityLink.no_device_key')}</Text> : null}
            {botLink.made?.ok && !botLink.linked ? (
              <View>
                <Text style={styles.privacyBody}>{t('circle.identityLink.paste_this', { bot: botLink.view.label })}</Text>
                <Text selectable style={styles.privacyBody} testID="mydata-link-bot-line">{botLink.made.line}</Text>
                <Pressable onPress={() => { Share.share({ message: botLink.made.line }).catch(() => {}); }} testID="mydata-link-bot-share">
                  <Text style={styles.actionMutedLabel}>{t('circle.identityLink.share')}</Text>
                </Pressable>
                <Text style={styles.privacyBody}>{t('circle.identityLink.code')}</Text>
                <Text style={[styles.privacyBody, { fontWeight: '600' }]} testID="mydata-link-bot-code">{botLink.made.code}</Text>
                <Text style={styles.privacyBody}>{t('circle.identityLink.waiting')}</Text>
              </View>
            ) : null}
            {botLink.linked ? <Text style={styles.privacyBody} testID="mydata-link-bot-linked">{t('circle.identityLink.linked', { bot: botLink.view.label })}</Text> : null}
          </View>
        ) : null}
      </ActSection>
    ) : null),
    // ── Herstel: the way back, in a group of its own ──
    // The person's lock: on the web a code wraps the key; on the phone the key sits in the OS keystore behind the
    // phone's own screen lock, so the phone says that, true as written (only when a screen lock is set), and offers no
    // switch (a declared difference, docs/conventions/web-mobile-exceptions.md).
    'app-lock': () => (
      <Section title={t('circle.lock.section_title')}>
        <Text style={styles.privacyBody} testID="mydata-app-lock-fact">{t('circle.lock.phone_fact')}</Text>
      </Section>
    ),
    'recovery-phrase': () => (
      <ActSection>
        <Pressable style={styles.action} onPress={revealMnemonic} testID="mydata-mnemonic">
          <Text style={styles.actionLabel}>{t('circle.mydata.view_mnemonic')}</Text>
        </Pressable>
        <Pressable style={styles.action} onPress={() => setPhraseStep('check')} testID="mydata-mnemonic-check">
          <Text style={styles.actionLabel}>{t('circle.mydata.check_mnemonic')}</Text>
        </Pressable>
      </ActSection>
    ),
    'restore': () => (
      <ActSection>
        <Pressable style={[styles.action, styles.actionMuted]} onPress={() => setWizard('restore')} testID="mydata-restore">
          <Text style={styles.actionMutedLabel}>{t('circle.mydata.restore')}</Text>
        </Pressable>
      </ActSection>
    ),
    // The recovery file: the circle list sealed to the phrase — save it, or load it after a restore.
    'recovery-file': () => (
      <ActSection>
        <Pressable style={styles.action} onPress={() => setWizard('recovery-export')} testID="mydata-recovery-export">
          <Text style={styles.actionLabel}>{t('circle.mydata.recovery_export')}</Text>
        </Pressable>
        <Pressable style={[styles.action, styles.actionMuted]} onPress={() => setWizard('recovery-import')} testID="mydata-recovery-import">
          <Text style={styles.actionMutedLabel}>{t('circle.mydata.recovery_import')}</Text>
        </Pressable>
      </ActSection>
    ),
    // After a restore (or any time): which of the person's personas this device also gets — the phrase is typed here.
    'personas-receive': () => (
      <ActSection>
        <Pressable style={[styles.action, styles.actionMuted]} onPress={() => setWizard('receive-personas')} testID="mydata-receive-personas">
          <Text style={styles.actionMutedLabel}>{t('circle.mydata.receive_personas')}</Text>
        </Pressable>
      </ActSection>
    ),
    // take everything off this device: the `remove-everything-here` op after the confirm (what goes, what stays). It
    // marks and asks the restart; the next start clears before it opens anything (App.js). Web: circleMyData.js.
    'remove-everything': () => (
      <Section title={t('circle.remove_everything.title')}>
        <Text style={styles.privacyBody}>{t('circle.remove_everything.lede')}</Text>
        <Pressable style={[styles.action, styles.actionDanger]} testID="mydata-remove-everything"
          onPress={() => {
            Alert.alert(t('circle.remove_everything.confirm_title'), t('circle.remove_everything.confirm_body'), [
              { text: t('circle.remove_everything.confirm_no'), style: 'cancel' },
              { text: t('circle.remove_everything.confirm_yes'), style: 'destructive', onPress: async () => {
                let r = null;
                try { r = await callSkill('basis', 'remove-everything-here', { confirmed: true }); } catch { r = null; }
                if (!r?.ok) Alert.alert(t('circle.remove_everything.title'), r?.error ?? t('circle.remove_everything.failed'));
              } },
            ], { cancelable: true });
          }}>
          <Text style={[styles.actionLabel, styles.actionDangerLabel]}>{t('circle.remove_everything.title')}</Text>
        </Pressable>
      </Section>
    ),
    'storage': () => (
      <>
        <Section title={t('circle.mydata.storage')}>
          <KV k={t('circle.mydata.pod')} v={t(podLine.key, podLine.vars)} />
          {/* What "local only" costs, said where the state is shown — web ≡ mobile (circleMyData.js). */}
          {podLine.state === 'signed-out' && (
            <Text style={styles.relayHint} testID="pod-local-consequence">
              {t('circle.mydata.pod_local_consequence')}
            </Text>
          )}
          {dataLocation.podRoot ? <KV k={t('circle.mydata.pod_root')} v={dataLocation.podRoot} /> : null}
          {/* cluster J — pod sign-in entry (the v2 UI had none). When signed out: pod provider + Connect. */}
          {podCapable && !podSignedIn && (
            <View style={styles.signin}>
              {/* the one provider list + the free address (PodProviderPicker: My data and the restore screen share it) */}
              <PodProviderPicker value={issuer} onChange={setIssuer} testIDPrefix="mydata-pod" />
              <Pressable style={[styles.action, signingIn && styles.actionMuted]} onPress={doSignIn} disabled={signingIn} testID="mydata-pod-signin">
                <Text style={styles.actionLabel}>{signingIn ? t('circle.mydata.pod_connecting') : t(podLine.action)}</Text>
              </Pressable>
              {signInErr ? <Text style={styles.signinErr}>{signInErr}</Text> : null}
            </View>
          )}
          {podCapable && podLine.state !== 'signed-out' && (
            <Pressable style={[styles.action, styles.actionMuted]} onPress={doSignOut} testID="mydata-pod-signout">
              <Text style={styles.actionMutedLabel}>{t('circle.mydata.pod_signout')}</Text>
            </Pressable>
          )}
        </Section>
      </>
    ),
  };

  // the wizards and sheets a section opens (restore, recovery file, enrol, replace, revoke, the phrase):
  // mounted on whichever screen paints that section
  const overlays = (
    <>
        <RestoreFromMnemonicWizardModal visible={wizard === 'restore'} callSkill={callSkill} t={t} theme={theme} onClose={() => setWizard(null)} onDispatched={() => {}} onPickFile={pickRecoveryFile} />
        {(wizard === 'recovery-export' || wizard === 'recovery-import') && (
          <RecoveryFileWizardModal
            visible mode={wizard === 'recovery-export' ? 'export' : 'import'} callSkill={callSkill} t={t} theme={theme}
            onClose={() => setWizard(null)} onDispatched={() => {}}
            // kept WHERE THE PERSON CHOOSES (Android's folder picker), never the share sheet: the share sheet offered chat
            // apps and "Copy text", and nothing stayed on the phone to load after a wipe (a walk, 2026-11-27)
            onSaveFile={async (text, name) => {
              const w = fileSaveWords(await saveFileToChosenPlace({ text, name, mime: 'application/json' }));
              return w ? t(w.key, w.params) : null;
            }}
            onPickFile={pickRecoveryFile}
          />
        )}
        <EnrollDeviceModal visible={wizard === 'enroll'} callSkill={callSkill} onClose={() => setWizard(null)} beforeOffer={askRelayIfNone} />
        <ReceivePersonasModal visible={wizard === 'receive-personas'} callSkill={callSkill} onClose={() => setWizard(null)} />
        {relayQuestionModal}
        <CeremonyFlowModal visible={wizard === 'replace'} flowId="replace-device" keyPrefix="replace" callSkill={callSkill} onClose={() => { forgetCircleSealStrategies(); setWizard(null); }}
          onOpenPoints={typeof doors.points === 'function' ? doors.points : null} />
        <CeremonyFlowModal visible={wizard === 'claim-companion'} flowId="claim-companion" keyPrefix="companionClaim" inputName="claim"
          placeholderKey="circle.companionClaim.placeholder" callSkill={callSkill} onClose={() => setWizard(null)} />
        <CeremonyFlowModal
          visible={!!revokeTarget}
          deviceId={revokeTarget}
          callSkill={callSkill}
          onClose={() => { setRevokeTarget(null); load(); }}
        />

        {/* S5 — one-time recovery-phrase reveal (pinboard getMnemonicOnce). */}
        <Modal visible={!!mnemonic} animationType="fade" transparent onRequestClose={() => setMnemonic(null)}>
          <Pressable style={styles.mBackdrop} onPress={() => setMnemonic(null)}>
            <Pressable style={styles.mCard} onPress={(e) => e.stopPropagation()} testID="mydata-mnemonic-reveal">
              <Text style={styles.mTitle}>{t('circle.mydata.mnemonic_title')}</Text>
              {mnemonic?.words
                ? (<>
                    <Text style={styles.mWarn}>{t('circle.mydata.mnemonic_warn')}</Text>
                    <Text style={styles.mWords} selectable>{mnemonic.words}</Text>
                    {mnemonic.noLockKey ? <Text style={styles.mWarn} testID="mydata-mnemonic-nolock">{t(mnemonic.noLockKey)}</Text> : null}
                  </>)
                : (<Text style={styles.mWarn}>{t('circle.mydata.mnemonic_none')}</Text>)}
              {mnemonic?.words ? (
                <Pressable style={styles.action} onPress={() => { setMnemonic(null); setPhraseStep('confirm'); }} testID="mydata-mnemonic-typeback">
                  <Text style={styles.actionLabel}>{t('circle.mydata.mnemonic_typeback')}</Text>
                </Pressable>
              ) : null}
              <Pressable style={styles.action} onPress={() => setMnemonic(null)}>
                <Text style={styles.actionLabel}>{t('common.close')}</Text>
              </Pressable>
            </Pressable>
          </Pressable>
        </Modal>
        <OwnerPhraseTypeBack visible={phraseStep !== null} mode={phraseStep ?? 'check'} callSkill={callSkill}
          onConfirmed={() => { onboardingFlags.markKeySaved().catch(() => {}); }}
          onClose={() => setPhraseStep(null)} />
    </>
  );

  // every section lives in a settings group: this screen paints the group's declared sections, nothing else
  return (
    <ScrollView ref={scrollRef} keyboardShouldPersistTaps="handled" style={styles.wrap} contentContainerStyle={[styles.content, { paddingTop: 16 + insets.top }, { paddingBottom: FAB_CLEARANCE }]} testID="circle-settings-group">
      <View style={styles.header}>
        {typeof onBack === 'function' && <Pressable onPress={onBack} testID="mydata-back"><Text style={styles.back}>{t('circle.settings_home.back')}</Text></Pressable>}
        <Text style={styles.title}>{groupTitle ?? t('circle.settings_home.title')}</Text>
      </View>
      {(Array.isArray(only) ? only : []).map((id) => {
        // each section in a slot of its own, so "Find a setting" can scroll to it and mark it (web: data-section)
        const painted = painters[id]?.() ?? null;
        return painted ? (
          <View key={id} onLayout={onSlotLayout(id)} testID={`settings-section-${id}`}>
            <FoundSection.Provider value={found === id}>{painted}</FoundSection.Provider>
          </View>
        ) : null;
      })}
      {overlays}
    </ScrollView>
  );
}

const makeStyles = (theme) => StyleSheet.create({
  wrap: { flex: 1, backgroundColor: theme.color.paper },
  content: { padding: 16, gap: 16, paddingBottom: 80 },
  header: { flexDirection: 'row', alignItems: 'baseline', gap: 12 },
  back: { fontSize: 13, color: theme.color.inkSoft },
  title: { fontFamily: theme.font.serif, fontSize: 22, fontWeight: '600', color: theme.color.ink },
  section: { borderWidth: 1, borderColor: theme.color.line, borderRadius: theme.radius.md, padding: 12, gap: 8, backgroundColor: theme.color.paper },
  sectionTitle: { fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 1, color: theme.color.inkSoft },
  kv: { flexDirection: 'row', gap: 10 },
  k: { flex: 0.35, fontSize: 13, color: theme.color.inkSoft },
  v: { flex: 1, fontSize: 13, color: theme.color.ink },
  privacy: { gap: 2 },
  privacyTitle: { fontSize: 13, fontWeight: '600', color: theme.color.ink },
  privacyBody: { fontSize: 13, color: theme.color.inkSoft, lineHeight: 18 },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 6 },
  switchLabel: { fontSize: 14, color: theme.color.ink, flex: 1, marginRight: 12 },
  doorRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 12 },
  doorText: { fontSize: 15, color: theme.color.ink },
  doorArrow: { fontSize: 15, color: theme.color.inkSoft, marginLeft: 12 },
  // P1 §4 tail — the retention choice row (web parity).
  retentionRow:         { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 },
  retentionChoice:      { paddingHorizontal: 11, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: theme.color.line },
  retentionChoiceOn:    { backgroundColor: theme.color.card, borderColor: theme.color.ink },
  retentionChoiceText:  { fontSize: 12.5, color: theme.color.inkSoft },
  retentionChoiceTextOn:{ color: theme.color.ink, fontWeight: '600' },
  relayEdit: { marginTop: 10, flexDirection: 'row', alignItems: 'center', gap: 8 },
  relayCode: { flex: 0, marginTop: 8 },
  relayInput: { flex: 1, fontSize: 14, paddingVertical: 9, paddingHorizontal: 12, borderWidth: 1, borderColor: theme.color.line, borderRadius: theme.radius.md, color: theme.color.ink, backgroundColor: theme.color.white },
  // the theme's primary button (ink on light, light on dark): `terracotta` was the retired linen theme's and has no value now
  relaySave: { paddingVertical: 9, paddingHorizontal: 14, borderRadius: theme.radius.md, backgroundColor: theme.color.accent },
  relaySaveText: { fontSize: 14, fontWeight: '600', color: theme.color.accentContrast },
  relayNote: { marginTop: 6, fontSize: 12, color: theme.color.ink },
  relayHint: { marginTop: 4, fontSize: 12, color: theme.color.inkSoft },
  signin: { marginTop: 10, gap: 8 },
  signinErr: { fontSize: 12, color: '#b3261e' },
  // Display-theme pill toggle (mono, ink-outlined; active inverts to ink) —
  // mirror of web's .cc-mydata__theme-toggle / onderling.org's #theme-toggle.
  themeToggle:       { flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignSelf: 'flex-start' },
  themeBtn:          { borderWidth: 1.5, borderColor: theme.color.ink, borderRadius: 999, paddingVertical: 4, paddingHorizontal: 12, backgroundColor: 'transparent' },
  themeBtnActive:    { backgroundColor: theme.color.ink },
  themeBtnText:      { fontFamily: theme.font.mono, fontSize: 11.5, color: theme.color.ink },
  themeBtnTextActive:{ color: theme.color.card, fontWeight: '700' },
  action: { alignSelf: 'flex-start', borderWidth: 1, borderColor: theme.color.accent, borderRadius: theme.radius.md, paddingVertical: 8, paddingHorizontal: 14 },
  actionLabel: { fontSize: 13, fontWeight: '600', color: theme.color.accent },
  actionDanger: { borderColor: theme.color.danger },
  actionDangerLabel: { color: theme.color.danger },
  actionActive: { backgroundColor: theme.color.accent, borderColor: theme.color.accent },
  actionActiveLabel: { color: theme.color.white },
  actionMuted: { borderColor: theme.color.line },
  actionMutedLabel: { fontSize: 13, fontWeight: '600', color: theme.color.inkSoft },
  mBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 20 },
  mCard: { backgroundColor: theme.color.paper, borderRadius: theme.radius.md, borderWidth: 1, borderColor: theme.color.line, padding: 18, gap: 12 },
  mTitle: { fontFamily: theme.font.serif, fontSize: 18, fontWeight: '600', color: theme.color.ink },
  mWarn: { fontSize: 13, color: theme.color.inkSoft, lineHeight: 18 },
  mWords: { fontSize: 15, lineHeight: 24, color: theme.color.ink, borderWidth: 1, borderColor: theme.color.line, borderStyle: 'dashed', borderRadius: theme.radius.md, padding: 12 },
});
