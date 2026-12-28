/**
 * The relay question (mobile presenter + the hook a screen composes) — web parity: relayQuestionDialog.js.
 *
 * There is no default relay. When this device knows none, the first action that needs one (an invite, an
 * add-device offer) asks. The shared `createRelayQuestion` decides WHEN; this asks, checks the value with the
 * shared `normalizeRelayUrl`, and hands it to the screen's own relay-setting path (`apply`), so nothing here stores
 * it. One question per app session: "Later" on any screen holds for all of them.
 */
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Modal, View, Text, Pressable, StyleSheet } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createRelayQuestion, knownRelayUrl, createConnectionPoints, adoptInheritedPoint, takeUpPointByHand } from '../../../../basis/src/v2/connectionPoints.js';
import { phonePointTakeUp } from '../../core/relaySettingRN.js';
import { phoneConnectionPointsIo } from '../../core/connectionPointsRN.js';   // sealed at rest on the phone
import { nameShown } from '../../../../basis/src/v2/personLabel.js';
import { asyncStorageRelayIo, normalizeRelayUrl } from '../../../../basis/src/v2/relayPref.js';
import { saveRelayWithCode } from '../../../../basis/src/v2/relayCodes.js';   // the tester code typed with the address
import { useTheme } from './themeContext.js';
import { t } from '../../core/localisation.js';
import ThemedTextInput from './ThemedTextInput.js';   // every text input's colours come from the theme (lint-themed-inputs)

// What this device knows about relays right now: the saved setting, the build argument, the circles' points.
/** What this device knows of a relay right now: the saved setting, the build argument, the points (an invite reads it too). */
export const readKnownRelay = async () => ({
  saved: await asyncStorageRelayIo(AsyncStorage).load(),
  arg: process.env.EXPO_PUBLIC_CIRCLE_RELAY_URL ?? null,
  list: createConnectionPoints({ initial: await phoneConnectionPointsIo(AsyncStorage).load(), save: () => {} }).list(),
});

// One per app session, shared by every screen that asks.
// exported: Vandaag's reach card asks the same predicate (does this device know a relay at all)
export const relayQuestion = createRelayQuestion({ read: readKnownRelay });

/**
 * A device with no relay of its own adopts the point a scanned card brought (the shared `adoptInheritedPoint`), through
 * a SAVING points store, so the boot choice reconnects to it after a restart. Web parity: circleApp's adoptContactPoint.
 * @param {object} agent  the bundle's agent (its `addRelay` dials)
 * @returns {(contact: object) => Promise<{adopted: string|null, say: string|null}>}
 */
/**
 * The add-contact sheet's "use this connection point": the person takes a card's left-out local point up herself, the
 * way the points screen's Add does (the shared `takeUpPointByHand`). Web parity: circleApp's addContactWithSheet.
 * @param {object} bundle
 * @returns {(url: string) => Promise<{ok: boolean, listed: boolean, errorKey: string|null}>}
 */
export function cardPointTaker(bundle) {
  return async (url) => takeUpPointByHand(url, await phonePointTakeUp(bundle, AsyncStorage));
}

export function contactPointAdopter(agent) {
  return async (contact) => {
    const io = phoneConnectionPointsIo(AsyncStorage);
    const store = createConnectionPoints({ initial: await io.load(), save: io.save });
    return adoptInheritedPoint({
      store, knowsRelay: await relayQuestion.knows(), points: contact?.points ?? [],
      dial: (url) => agent?.addRelay?.(url, { awaitReady: true }), name: nameShown(contact, t), t,
    });
  };
}

/** The relay this device knows (an add-device offer names it), or null. */
export async function currentRelayUrl() {
  try { return knownRelayUrl(await readKnownRelay()); } catch { return null; }
}

/**
 * @param {(url: string) => Promise<any>} apply  the screen's relay-setting path (saves + reconnects)
 * @param {Function} [callSkill]  the bundle's call path: a tester code typed with the address is kept for that relay
 *   (`set-relay-code`) BEFORE the setting dials it
 * @returns {{ askRelayIfNone: () => Promise<void>, relayQuestionModal: React.ReactNode }}
 */
export function useRelayQuestion(apply, callSkill = null) {
  const [open, setOpen] = useState(false);
  const resolveRef = useRef(null);
  const askRelayIfNone = useCallback(async () => {
    if (!(await relayQuestion.check()).ask) return;
    const answer = await new Promise((resolve) => { resolveRef.current = resolve; setOpen(true); });
    setOpen(false);
    const url = answer?.url ?? null;
    if (!url) { relayQuestion.later(); return; }
    // the code typed with it is kept for that address before the setting dials it (the Connection field's same save)
    try { await saveRelayWithCode({ callSkill, apply: (u) => apply?.(u), url, code: answer.code }); } catch { /* the setting path reports its own failure */ }
  }, [apply, callSkill]);
  const onResolve = useCallback((url, code = null) => { const r = resolveRef.current; resolveRef.current = null; r?.(url ? { url, code } : null); }, []);
  const relayQuestionModal = open ? <RelayQuestionModal onResolve={onResolve} /> : null;
  return { askRelayIfNone, relayQuestionModal };
}

export default function RelayQuestionModal({ onResolve }) {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const [value, setValue] = useState('');
  const [code, setCode] = useState('');   // the relay operator's tester code, if they gave one: never shown back
  const [invalid, setInvalid] = useState(false);
  const save = () => {
    const url = normalizeRelayUrl(value);
    if (!url) { setInvalid(true); return; }
    onResolve?.(url, code.trim() || null);
  };
  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => onResolve?.(null)}>
      <View style={styles.backdrop}>
        <View style={styles.card} testID="relay-question">
          <Text style={styles.title}>{t('circle.settings.relayAsk_title')}</Text>
          <Text style={styles.body}>{t('circle.settings.relayAsk_body')}</Text>
          <ThemedTextInput
            style={styles.input}
            value={value}
            onChangeText={(v) => { setValue(v); setInvalid(false); }}
            placeholder={t('circle.settings.relayEndpoint_placeholder')}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            onSubmitEditing={save}
            testID="relay-question-input"
          />
          <ThemedTextInput
            style={styles.input}
            value={code}
            onChangeText={setCode}
            placeholder={t('circle.mydata.relay_code_placeholder')}
            autoCapitalize="none"
            autoCorrect={false}
            secureTextEntry
            onSubmitEditing={save}
            testID="relay-question-code"
          />
          {invalid ? <Text style={styles.error}>{t('circle.settings.relayAsk_invalid')}</Text> : null}
          <View style={styles.row}>
            <Pressable style={styles.cancel} onPress={() => onResolve?.(null)} testID="relay-question-later">
              <Text style={styles.cancelText}>{t('circle.settings.relayAsk_later')}</Text>
            </Pressable>
            <Pressable style={styles.button} onPress={save} testID="relay-question-save">
              <Text style={styles.buttonText}>{t('circle.settings.relayAsk_save')}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const makeStyles = (theme) => StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 20 },
  card: { backgroundColor: theme.color.card, borderRadius: 10, padding: 18 },
  title: { fontSize: 17, fontWeight: '700', color: theme.color.ink, marginBottom: 6 },
  body: { fontSize: 14, color: theme.color.ink, marginBottom: 10 },
  input: { borderWidth: 1, borderColor: theme.color.line, borderRadius: 8, padding: 8, color: theme.color.ink, marginBottom: 8 },
  error: { fontSize: 13, color: theme.color.danger ?? theme.color.ink, marginBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 12, marginTop: 8 },
  button: { paddingVertical: 8, paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: theme.color.line },
  buttonText: { color: theme.color.ink, fontSize: 14 },
  cancel: { paddingVertical: 8, paddingHorizontal: 6 },
  cancelText: { color: theme.color.inkSoft, fontSize: 14 },
});
