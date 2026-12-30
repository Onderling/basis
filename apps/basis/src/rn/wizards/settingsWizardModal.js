/**
 * **Platform: RN**.  Mobile parity for
 * src/web/wizards/settingsWizard.js.
 *
 * NOT a stepper — a settings panel.  Reads pinboard profile +
 * holiday-mode via loadSettings, then exposes:
 *   - "Your name": ONE field, saved by the shared saveYourName (the name in circles and the card's name, as typed)
 *   - holiday-mode toggle (pinboard.setHolidayMode)
 *
 * Shares src/core/wizards/settingsState.js with web.
 *
 * Future Bundle F reframes this to a per-app composed settings
 * screen (each app provides its own — see priority doc).  For now
 * this matches web's settingsWizard 1:1.
 */
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Modal, View, ScrollView, StyleSheet, Pressable, Text, TouchableOpacity } from 'react-native';

import {
  initialState, loadSettings,
  setHolidayMode,
} from '../../core/wizards/settingsState.js';
import { yourNameOf, saveYourName } from '../../v2/yourName.js';   // "Your name": the one name field, shared with web
import { nameCardWords } from '../../v2/onboardingStrip.js';      // the name's answer in words, said the same everywhere

import {
  Body, Field, Actions, ErrorBanner, WizardTheme, themeColors,
} from './_kit.js';
import { KNOWN_ISSUERS } from '@onderling/oidc-session-rn';   // the one provider list (no Expo deps on this entry)

// Pod sign-in section (Bundle I, 2026-05-27).  Mirrors
// apps/tasks-mobile/src/screens/PodSettingsScreen.jsx: status row,
// issuer picker, sign-in / sign-out buttons.  Without provisioned
// creds (pending), startSignIn returns a "no issuer redirect"
// style error — UI surfaces it without crashing.
// The providers offered are the sign-in package's ONE list (Inrupt, SolidCommunity, SolidWeb; product names, not
// translated); My data offers the same list beside its free address field. Until 2026-11-27 this wizard kept a copy.


export default function SettingsWizardModal({
  visible, theme = null, callSkill, onClose, t,
  // Bundle I (2026-05-27) — pod + relay surfaces on mobile.  When
  // these are absent (older callers), the corresponding section is
  // hidden so the modal degrades gracefully.
  agent,                         // { relay: { url, status, address, connect, disconnect }, vault }
  onSignOut,                     // () => Promise<void> — tears down podAuth session
}) {
  const styles = useMemo(() => sheetStyles(themeColors(theme)), [theme]);
  const [state, setState] = useState(() => initialState());
  const [nameInput, setNameInput] = useState('');
  const [feedback, setFeedback] = useState(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const next = { ...state };
      await loadSettings({ state: next, callSkill });
      if (active) {
        setState(next);
        setNameInput(yourNameOf(next.profile));
      }
    })();
    return () => { active = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const flash = (msg) => { setFeedback(msg); setTimeout(() => setFeedback(null), 2_500); };

  // "Your name", one field: the shared save, its answer in the shared words (a bot's name refused, a half-save said so)
  const onSaveName = useCallback(async () => {
    const r = await saveYourName(nameInput, { callSkill, profile: state.profile });
    if (r.ok) setState((st) => ({ ...st, profile: { ...(st.profile ?? {}), handle: r.name, displayName: r.name } }));
    flash(nameCardWords(r, t));
  }, [callSkill, nameInput, state.profile]);

  const onToggleHoliday = useCallback(async () => {
    const r = await setHolidayMode({ callSkill, on: !state.holiday });
    if (r.ok) setState((s) => ({ ...s, holiday: r.holidayMode }));
    flash(r.ok ? `✓ ${t('circle.wizard.settings.holiday')}: ${t(r.holidayMode ? 'circle.params.opt.on' : 'circle.params.opt.off')}` : `✗ ${r.error}`);
  }, [callSkill, state.holiday]);

  // ── Pod sign-in state + handlers ───────────────────────────────
  const [podSession, setPodSession] = useState(null);  // the `whoami` reply when signed in, else null
  const [podCapable, setPodCapable] = useState(false);  // does this build have a pod session at all
  const [podBusy, setPodBusy]       = useState(false);
  const [podError, setPodError]     = useState(null);
  const [pickerIssuer, setPickerIssuer] = useState(KNOWN_ISSUERS[0].id);
  const [customIssuer, setCustomIssuer] = useState('');

  // Through the waist: `whoami` reports the session, and the op is the only thing that knows podAuth.
  // `ok:false` means this build has no pod-session capability, which is what the presence of a `podAuth`
  // prop used to stand for.
  useEffect(() => {
    if (!visible || typeof callSkill !== 'function') return;
    let live = true;
    callSkill('basis', 'whoami', {})
      .then((r) => {
        if (!live) return;
        setPodCapable(r?.ok !== false);
        setPodSession(r?.signedIn && r.webid ? r : null);
      })
      .catch(() => { if (live) setPodSession(null); });
    return () => { live = false; };
  }, [visible, callSkill]);

  const onPodSignIn = useCallback(async () => {
    if (typeof callSkill !== 'function') return;
    setPodBusy(true);
    setPodError(null);
    try {
      const issuer = pickerIssuer === 'custom'
        ? customIssuer.trim()
        : KNOWN_ISSUERS.find((i) => i.id === pickerIssuer)?.url;
      if (!issuer) {
        setPodError(t('circle.wizard.settings.pod_no_issuer'));
      } else {
        const result = await callSkill('basis', 'signin', { issuer });
        if (result?.error) setPodError(String(result.error));
        else setPodSession(await callSkill('basis', 'whoami', {}).catch(() => null));
      }
    } catch (err) {
      setPodError(err?.message ?? String(err));
    } finally {
      setPodBusy(false);
    }
  }, [callSkill, pickerIssuer, customIssuer]);

  const onPodSignOut = useCallback(async () => {
    if (podBusy) return;
    setPodBusy(true);
    setPodError(null);
    try {
      if (typeof onSignOut === 'function') await onSignOut();
      setPodSession(null);
    } catch (err) {
      setPodError(err?.message ?? String(err));
    } finally {
      setPodBusy(false);
    }
  }, [podBusy, onSignOut]);

  // ── NKN relay state + handlers ─────────────────────────────────
  // `agent.relay.url` is the currently-applied URL.  Showing it
  // first means a fresh modal already reflects state without an
  // extra round-trip.
  const [relayInput, setRelayInput] = useState('');
  const [relayBusy, setRelayBusy]   = useState(false);
  const [relayError, setRelayError] = useState(null);
  const currentRelay  = agent?.relay?.url ?? '';
  const currentStatus = agent?.relay?.status ?? 'unknown';

  useEffect(() => {
    if (!visible) return;
    setRelayInput(currentRelay);
    setRelayError(null);
  }, [visible, currentRelay]);

  // The connection point is set through the waist: the shared `set-relay` op (localBuiltins.js) checks the address
  // (wss, or plain ws on the own machine or network), keeps it and connects, and says each outcome in the person's
  // language. The wizard used to do all of that itself, in English, on the transport directly.
  const runSetRelay = useCallback(async (args, after) => {
    if (typeof callSkill !== 'function') return;
    setRelayBusy(true);
    setRelayError(null);
    try {
      const r = await callSkill('basis', 'set-relay', args);
      if (r?.ok === false) setRelayError(String(r.error ?? ''));
      else { after?.(); if (r?.message) flash(`✓ ${r.message}`); }
    } catch (err) {
      setRelayError(err?.message ?? String(err));
    } finally {
      setRelayBusy(false);
    }
  }, [callSkill]);
  const onSaveRelay = useCallback(() => runSetRelay({ url: relayInput.trim() }), [runSetRelay, relayInput]);
  const onClearRelay = useCallback(() => runSetRelay({ clear: true }, () => setRelayInput('')), [runSetRelay]);

  return (
    <WizardTheme theme={theme}>
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable
          style={[styles.sheet, { backgroundColor: themeColors(theme).card }]}
          onPress={(e) => e.stopPropagation()}
          testID="settings-wizard"
        >
          <ScrollView style={styles.scroll}>
            <Body title={t('circle.wizard.settings.title')} intro={t('circle.wizard.settings.intro')}>
              {state.loading ? (
                <Text style={styles.loading}>Loading…</Text>
              ) : (
                <>
                  <View style={styles.section}>
                    <Field
                      label={t('circle.profile.your_name')}
                      value={nameInput}
                      onChangeText={setNameInput}
                      placeholder={t('circle.profile.your_name_hint')}
                    />
                    <TouchableOpacity onPress={onSaveName} style={styles.saveBtn} testID="settings-name-save">
                      <Text style={styles.saveBtnText}>{t('circle.wizard.settings.save')}</Text>
                    </TouchableOpacity>
                  </View>
                  <View style={styles.section}>
                    <View style={styles.row}>
                      <Text style={styles.rowLabel}>{t('circle.wizard.settings.holiday')}</Text>
                      <TouchableOpacity
                        onPress={onToggleHoliday}
                        style={[styles.toggle, state.holiday && styles.toggleOn]}
                      >
                        <Text style={[styles.toggleText, state.holiday && styles.toggleTextOn]}>
                          {t(state.holiday ? 'circle.params.opt.on' : 'circle.params.opt.off')}
                        </Text>
                      </TouchableOpacity>
                    </View>
                    <Text style={styles.hint}>{t('circle.wizard.settings.holiday_hint')}</Text>
                  </View>
                  {feedback && (
                    <Text style={[styles.feedback,
                      feedback.startsWith('✓') ? styles.feedbackOk : styles.feedbackError]}>
                      {feedback}
                    </Text>
                  )}
                  <ErrorBanner message={state.loadError} />

                  {/* ── Pod sign-in section ─────────────────────────── */}
                  {podCapable ? (
                    <View style={styles.section} testID="settings-pod-section">
                      <Text style={styles.sectionHeader}>{t('circle.wizard.settings.pod_section')}</Text>
                      {podSession?.webid ? (
                        <>
                          <View style={styles.row}>
                            <Text style={styles.rowLabel}>WebID</Text>
                            <Text style={styles.rowValue} numberOfLines={2} selectable>
                              {podSession.webid}
                            </Text>
                          </View>
                          <TouchableOpacity
                            onPress={onPodSignOut}
                            disabled={podBusy}
                            style={[styles.saveBtn, styles.saveBtnSecondary, podBusy && styles.btnDisabled]}
                            accessibilityLabel="settings-pod-signout"
                          >
                            <Text style={[styles.saveBtnText, styles.saveBtnTextSecondary]}>
                              {t(podBusy ? 'circle.wizard.settings.pod_disconnecting' : 'circle.mydata.pod_signout')}
                            </Text>
                          </TouchableOpacity>
                        </>
                      ) : (
                        <>
                          <Text style={styles.hint}>{t('circle.wizard.settings.pod_hint')}</Text>
                          <Text style={styles.rowLabel}>{t('circle.mydata.pod_issuer')}</Text>
                          {KNOWN_ISSUERS.map((iss) => (
                            <TouchableOpacity
                              key={iss.id}
                              onPress={() => setPickerIssuer(iss.id)}
                              style={styles.radioRow}
                              accessibilityRole="radio"
                              accessibilityState={{ selected: pickerIssuer === iss.id }}
                            >
                              <View style={[styles.radio, pickerIssuer === iss.id && styles.radioOn]} />
                              <Text style={styles.radioLabel}>{iss.label}</Text>
                            </TouchableOpacity>
                          ))}
                          <TouchableOpacity
                            onPress={() => setPickerIssuer('custom')}
                            style={styles.radioRow}
                            accessibilityRole="radio"
                            accessibilityState={{ selected: pickerIssuer === 'custom' }}
                          >
                            <View style={[styles.radio, pickerIssuer === 'custom' && styles.radioOn]} />
                            <Text style={styles.radioLabel}>{t('circle.wizard.settings.other_url')}</Text>
                          </TouchableOpacity>
                          {pickerIssuer === 'custom' && (
                            <Field
                              label=""
                              value={customIssuer}
                              onChangeText={setCustomIssuer}
                              placeholder="https://login.example.org"
                              monospace
                            />
                          )}
                          <TouchableOpacity
                            onPress={onPodSignIn}
                            disabled={podBusy}
                            style={[styles.saveBtn, podBusy && styles.btnDisabled]}
                            accessibilityLabel="settings-pod-signin"
                          >
                            <Text style={styles.saveBtnText}>
                              {t(podBusy ? 'circle.mydata.pod_connecting' : 'circle.mydata.pod_sign_in')}
                            </Text>
                          </TouchableOpacity>
                        </>
                      )}
                      {podError && <Text style={styles.feedbackError}>{podError}</Text>}
                    </View>
                  ) : null}

                  {/* ── NKN relay section ───────────────────────────── */}
                  {agent?.relay ? (
                    <View style={styles.section} testID="settings-relay-section">
                      <Text style={styles.sectionHeader}>{t('circle.wizard.settings.relay_section')}</Text>
                      <View style={styles.row}>
                        <Text style={styles.rowLabel}>Status</Text>
                        <Text style={styles.rowValue}>{currentStatus}</Text>
                      </View>
                      {currentRelay ? (
                        <View style={styles.row}>
                          <Text style={styles.rowLabel}>Current</Text>
                          <Text style={styles.rowValue} numberOfLines={1} selectable>
                            {currentRelay}
                          </Text>
                        </View>
                      ) : null}
                      <Field
                        label={t('circle.wizard.settings.relay_url')}
                        value={relayInput}
                        onChangeText={setRelayInput}
                        placeholder="wss://relay.example.org"
                        monospace
                      />
                      <View style={styles.btnRow}>
                        <TouchableOpacity
                          onPress={onSaveRelay}
                          disabled={relayBusy}
                          style={[styles.saveBtn, relayBusy && styles.btnDisabled]}
                          accessibilityLabel="settings-relay-save"
                        >
                          <Text style={styles.saveBtnText}>
                            {t(relayBusy ? 'circle.mydata.relay_saving' : 'circle.settings.relayEndpoint_apply')}
                          </Text>
                        </TouchableOpacity>
                        {currentRelay ? (
                          <TouchableOpacity
                            onPress={onClearRelay}
                            disabled={relayBusy}
                            style={[styles.saveBtn, styles.saveBtnSecondary, relayBusy && styles.btnDisabled]}
                            accessibilityLabel="settings-relay-clear"
                          >
                            <Text style={[styles.saveBtnText, styles.saveBtnTextSecondary]}>{t('circle.settings.relayEndpoint_clear')}</Text>
                          </TouchableOpacity>
                        ) : null}
                      </View>
                      <Text style={styles.hint}>{t('circle.wizard.settings.relay_hint')}</Text>
                      {relayError && <Text style={styles.feedbackError}>{relayError}</Text>}
                    </View>
                  ) : null}
                </>
              )}
            </Body>
          </ScrollView>
          <Actions buttons={[{ label: t('common.done'), onPress: onClose, kind: 'primary' }]} />
        </Pressable>
      </Pressable>
    </Modal>
    </WizardTheme>
  );
}

/** The sheet's styles, from the theme's colours in force (`themeColors`): no colour of its own. */
function sheetStyles(c) {
  return StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: c.scrim, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: c.card, borderTopLeftRadius: 16, borderTopRightRadius: 16,
    maxHeight: '88%', minHeight: '60%',
  },
  scroll: { flexGrow: 1 },
  loading: { fontSize: 13, color: c.inkSoft, fontStyle: 'italic' },
  section: { gap: 6, marginTop: 12 },
  saveBtn: {
    alignSelf: 'flex-start',
    backgroundColor: c.accent, paddingHorizontal: 12, paddingVertical: 6,
    borderRadius: 999, marginTop: 4, borderWidth: 1.5, borderColor: c.accent,
  },
  saveBtnText: { color: c.accentContrast, fontSize: 13, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  rowLabel: { fontSize: 14, color: c.ink, fontWeight: '600' },
  toggle: {
    paddingHorizontal: 14, paddingVertical: 6, borderRadius: 14,
    backgroundColor: c.trackOff,
  },
  toggleOn: { backgroundColor: c.accent },
  toggleText: { color: c.ink, fontSize: 13, fontWeight: '600' },
  toggleTextOn: { color: c.accentContrast },
  hint: { fontSize: 11, color: c.inkSoft, marginTop: 2 },
  feedback: { fontSize: 13, marginTop: 12 },
  feedbackOk: { color: c.green },
  feedbackError: { color: c.danger, fontSize: 12, marginTop: 6 },
  // Bundle I additions — pod + relay sections.
  sectionHeader: {
    fontSize: 11, fontWeight: '700', color: c.inkSoft,
    textTransform: 'uppercase', letterSpacing: 0.6,
    marginTop: 16, marginBottom: 4,
  },
  rowValue:           { fontSize: 13, color: c.ink, flex: 1, marginLeft: 12 },
  saveBtnSecondary:   { backgroundColor: 'transparent', borderColor: c.ink, marginLeft: 8 },
  saveBtnTextSecondary: { color: c.ink },
  btnDisabled:        { opacity: 0.5 },
  btnRow:             { flexDirection: 'row', alignItems: 'center', marginTop: 6 },
  hint:               { fontSize: 11, color: c.inkSoft, marginTop: 4, lineHeight: 16 },
  radioRow:           { flexDirection: 'row', alignItems: 'center', paddingVertical: 4 },
  radio:              { width: 14, height: 14, borderRadius: 7, borderWidth: 2, borderColor: c.inkSoft, marginRight: 8 },
  radioOn:            { borderColor: c.accent, backgroundColor: c.accent },
  radioLabel:         { fontSize: 13, color: c.ink },
});
}
