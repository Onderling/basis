/**
 * RestoreFinishModal — the restore-finish FLOW's painter on mobile (web parity: circleApp's
 * showRestoreFinishFlow). After the reload a phrase ceremony asks for, the flow says what came back,
 * offers a recovery file when nothing did, asks whether anyone else could still use the old phone, and
 * runs the replace ceremony for a broken or lost one. The declaration lives on the household manifest;
 * the runner executes through the waist; this component paints renderFlow's view model with a bespoke
 * form per pause. Every branch ends on a screen that says what happened.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Modal, View, Text, Pressable, ScrollView, StyleSheet } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import { createFlowRunner, renderFlow } from '@onderling/app-manifest';
import { householdManifest } from '../../../../household/manifest.js';
import { forgetCircleSealStrategies } from '../../core/circlePods.js';
import { useTheme } from './themeContext.js';
import { t } from '../../core/localisation.js';
import { restoreFinishOutcome, restoreFinishCameFrom, confirmAloneIn, replayFlow, flowWorkingKey } from '../../../../basis/src/v2/restoreFinishView.js';
import PodProviderPicker from './PodProviderPicker.js';   // the one provider list + the free address (My data shares it)
import { useSheetCap, SHEET_SCROLL } from './sheetCap.js';
import ThemedTextInput from './ThemedTextInput.js';   // every text input's colours come from the theme (lint-themed-inputs)

const FLOW = householdManifest.flows.find((f) => f.id === 'restore-finish');
const OPS = new Map(householdManifest.operations.map((o) => [o.id, o]));

export default function RestoreFinishModal({ visible, callSkill, onClose, onOpenPoints = null }) {
  const sheetCap = useSheetCap(0.85);   // the card's cap in window pixels (sheetCap.js)
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const [inst, setInst] = useState(null);
  // a run in progress: the screen says it is working and offers nothing to press until the answer comes (web parity)
  const [busy, setBusy] = useState(false);
  const [phrase, setPhrase] = useState('');
  const [fileText, setFileText] = useState(null);
  const [fileName, setFileName] = useState(null);
  // which pod to sign in to: after a wipe nothing is known, so the picker starts empty (no default guessed)
  const [issuer, setIssuer] = useState('');
  const runnerRef = useRef(null);
  // the input each step got (never the file: a replay does not import it again), for the retire after the alone tap
  const givenRef = useRef({});

  useEffect(() => {
    if (!visible || typeof callSkill !== 'function') return;
    const runner = createFlowRunner({ ops: OPS, callSkill: (opId, args) => callSkill('household', opId, args) });
    runnerRef.current = runner;
    givenRef.current = {};
    setBusy(false);
    let alive = true;
    runner.start(FLOW, {})
      .then((r) => { if (alive) { setInst(r); setPhrase(''); setFileText(null); setFileName(null); } })
      .catch(() => { if (alive) onClose?.(); });
    return () => { alive = false; runnerRef.current = null; };
  }, [visible, callSkill]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!visible) return null;
  const view = inst ? renderFlow(FLOW, inst, { ops: OPS }) : null;
  const finish = () => { setInst(null); forgetCircleSealStrategies(); onClose?.(); };
  const submit = (input) => {
    const runner = runnerRef.current;
    if (!runner || !inst) return;
    if (inst?.awaiting?.step && inst.awaiting.step !== 'source') givenRef.current[inst.awaiting.step] = input;
    // "Not now" ends with no last screen: the flow closes at once (the shared decision, web parity)
    setBusy(true);
    runner.resume(FLOW, inst, { input }).then((r) => { setBusy(false); return (restoreFinishOutcome(r).closeAtOnce ? finish() : setInst(r)); }).catch(() => { setBusy(false); finish(); });
  };
  const pickFile = async () => {
    try {
      const r = await DocumentPicker.getDocumentAsync({ type: ['application/json', 'text/plain', '*/*'], copyToCacheDirectory: true });
      const asset = r?.assets?.[0];
      if (r?.canceled || !asset?.uri) return;
      setFileText(await FileSystem.readAsStringAsync(asset.uri));
      setFileName(asset.name ?? null);
    } catch { setFileText(null); setFileName(null); }
  };
  const status = inst?.steps?.status?.out ?? {};
  const Btn = ({ label, onPress, primary, testID }) => (
    <Pressable style={[styles.button, primary && styles.primary]} onPress={onPress} testID={testID}>
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>
  );

  let body = null;
  if (busy) {
    body = <Text style={styles.muted} testID="flow-working">{t(flowWorkingKey(FLOW, inst))}</Text>;
  } else if (view?.status === 'awaiting-input' && view.form?.step === 'source') {
    body = (
      <View>
        <Text style={styles.body}>{t('circle.restore_finish.empty_title')}</Text>
        <Text style={styles.muted}>{t('circle.restore_finish.circles_come_back')}</Text>
        {fileName ? <Text style={styles.muted}>{fileName}</Text> : null}
        <View style={styles.row}>
          <Btn label={t('circle.wizard.recovery.pick')} onPress={pickFile} testID="restore-finish-pick" />
          {fileText ? <Btn label={t('circle.restore_finish.source_file')} primary onPress={() => submit({ source: 'file', file: fileText })} testID="restore-finish-load" /> : null}
          {/* the pod the screen names: its provider chosen here (the same picker as My data), then the shared sign-in
              through the flow's own source step (web twin: circleApp) */}
          <PodProviderPicker value={issuer} onChange={setIssuer} testIDPrefix="restore-finish-pod" />
          {issuer.trim() ? <Btn label={t('circle.restore_finish.source_pod')} onPress={() => submit({ source: 'pod', issuer: issuer.trim() })} testID="restore-finish-pod" /> : null}
          <Btn label={t('circle.restore_finish.source_later')} onPress={() => submit({ source: 'later' })} testID="restore-finish-later" />
        </View>
      </View>
    );
  } else if (view?.status === 'awaiting-input' && view.form?.step === 'intent') {
    body = (
      <View>
        <Text style={styles.body}>{t('circle.restore_finish.status_ready')}</Text>
        <Text style={styles.muted}>{t(restoreFinishCameFrom(inst))}</Text>
        <Text style={styles.body}>{t('circle.restore_finish.intent_question')}</Text>
        {['broken', 'lost', 'adding'].map((intent) => (
          <Btn key={intent} label={t(`circle.restore_finish.intent_${intent}`)} onPress={() => submit({ intent })} testID={`restore-finish-${intent}`} />
        ))}
        <Text style={styles.muted}>{t('circle.restore_finish.intent_hint')}</Text>
      </View>
    );
  } else if (view?.status === 'awaiting-input' && view.form?.step === 'retire') {
    body = (
      <View>
        <Text style={styles.body}>{t('circle.restore_finish.phrase_body')}</Text>
        <ThemedTextInput
          style={styles.input} placeholder={t('circle.enroll.mnemonic_placeholder')} placeholderTextColor={theme.color.inkSoft}
          multiline autoCapitalize="none" autoCorrect={false} autoComplete="off" value={phrase} onChangeText={setPhrase}
          testID="restore-finish-mnemonic"
        />
        <View style={styles.row}>
          <Btn label={t('circle.replace.submit')} primary onPress={() => submit({ mnemonic: phrase })} testID="restore-finish-retire" />
          <Btn label={t('circle.confirm.cancel', { defaultValue: 'Annuleren' })} onPress={() => { runnerRef.current?.cancel(inst); finish(); }} />
        </View>
      </View>
    );
  } else if (view) {
    // the one shared decision of which sentence ends which branch (web parity by construction)
    const { messageKey, messageParams, retry, retiredCount, alone, noPoint, silentLines } = restoreFinishOutcome(inst, { t });
    const again = () => {
      const runner = runnerRef.current; if (!runner) return finish();
      setPhrase(''); runner.start(FLOW, {}).then((r) => setInst(r)).catch(() => finish());
    };
    if (!messageKey) return null;   // a branch with no last screen closes in `submit`; never paint an empty key
    body = (
      <View>
        <Text style={styles.body}>{t(messageKey, messageParams ?? undefined)}</Text>
        {/* why the history could not be checked: no connection point on this device; one button opens the connection points */}
        {noPoint ? (
          <View>
            <Text style={styles.body} testID="restore-finish-no-point">{t(noPoint.lineKey)}</Text>
            {typeof onOpenPoints === 'function' ? (
              <View style={styles.row}>
                <Btn label={t(noPoint.buttonKey)} primary testID="restore-finish-add-point" onPress={() => { finish(); onOpenPoints(); }} />
              </View>
            ) : null}
          </View>
        ) : null}
        {retiredCount > 0 ? <Text style={styles.muted}>{t('circle.restore_finish.done_devices')} {retiredCount}</Text> : null}
        {silentLines.map((l, i) => <Text key={`silent-${i}`} style={styles.body}>{t(l.lineKey, l.lineParams)}</Text>)}
        {alone ? (
          <View>
            <Text style={styles.body}>{t(alone.lineKey, alone.lineParams)}</Text>
            <View style={styles.row}>
              <Btn label={t(alone.buttonKey)} primary testID="restore-finish-alone"
                onPress={() => {
                  // the retire again, by itself, with the intent and phrase given (web parity)
                  const runner = runnerRef.current; if (!runner) return finish();
                  setBusy(true);
                  confirmAloneIn(callSkill, alone.ids).then(() => replayFlow(runner, FLOW, { given: givenRef.current }))
                    .then((r) => { setBusy(false); setInst(r); }).catch(() => { setBusy(false); finish(); });
                }} />
            </View>
          </View>
        ) : null}
        <View style={styles.row}>
          <Btn label={retry ? t('circle.enroll.retry') : t('common.close', { defaultValue: 'Sluiten' })} primary testID="restore-finish-close"
            onPress={() => {
              if (!retry) return finish();
              again();
            }} />
          {retry ? <Btn label={t('circle.confirm.cancel', { defaultValue: 'Annuleren' })} onPress={finish} /> : null}
        </View>
      </View>
    );
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => { runnerRef.current?.cancel(inst); finish(); }}>
      <View style={styles.backdrop}>
        <View style={[styles.card, sheetCap]} testID="restore-finish-modal">
          <Text style={styles.title}>{t('circle.restore_finish.title')}</Text>
          <ScrollView style={SHEET_SCROLL} keyboardShouldPersistTaps="handled">{body}</ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const makeStyles = (theme) => StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 20 },
  card: { backgroundColor: theme.color.card, borderRadius: 10, padding: 18 },
  title: { fontSize: 17, fontWeight: '700', color: theme.color.ink, marginBottom: 6 },
  body: { fontSize: 14, color: theme.color.ink, marginBottom: 8 },
  muted: { fontSize: 13, color: theme.color.inkSoft, marginBottom: 8 },
  input: { borderWidth: 1, borderColor: theme.color.line, borderRadius: 8, padding: 8, color: theme.color.ink, marginBottom: 8, minHeight: 72, textAlignVertical: 'top' },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 6 },
  button: { paddingVertical: 8, paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: theme.color.line, marginBottom: 6 },
  primary: { borderColor: theme.color.ink },
  buttonText: { color: theme.color.ink, fontSize: 14 },
});
