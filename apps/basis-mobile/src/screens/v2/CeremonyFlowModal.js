/**
 * CeremonyFlowModal — the ONE painter for the declared device ceremonies on mobile (web twin: circleApp's
 * `showCeremonyFlow`): revoke-device, replace-device, claim-companion — each a flow whose one step waits on one typed
 * thing (the phrase, the claim line), and whose submit tap is the person's consent. A pick a step declares
 * (`pickerSource`) offers its choices (`ceremonyChoices`) — never filled for them, not even with one choice.
 * Enroll keeps its own painter: its persona picker is ceremony-specific UI, not a flow form.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Modal, View, Text, StyleSheet } from 'react-native';
import Btn from './Btn.js';   // the one button family (lint-mobile-buttons)
import { createFlowRunner, renderFlow } from '@onderling/app-manifest';
import { householdManifest } from '../../../../household/manifest.js';
import { useTheme } from './themeContext.js';
import { t } from '../../core/localisation.js';
import { ceremonyOutcomeText, ceremonyFinished, ceremonyHeldChoices } from '../../../../basis/src/v2/ceremonyOutcome.js';
import { confirmAloneIn, replayFlow, flowWorkingKey } from '../../../../basis/src/v2/restoreFinishView.js';
import { ceremonyChoices, makePickerFetcher } from '../../../../basis/src/forms/pickerChoices.js';
import ThemedTextInput from './ThemedTextInput.js';   // every text input's colours come from the theme (lint-themed-inputs)

const OPS = new Map(householdManifest.operations.map((o) => [o.id, o]));

/**
 * One modal for the one-step device ceremonies (they share a shape — one thing typed, one step, one outcome):
 * `flowId: 'revoke-device'` retires ONE device named by `deviceId`; `flowId: 'replace-device'` retires every other
 * device (the restore wizard's "this is my phone now"); `flowId: 'claim-companion'` makes the person the owner of a
 * companion node (`inputName: 'claim'`, the line the node prints). `keyPrefix` picks the copy.
 */
export default function CeremonyFlowModal({ visible, deviceId, callSkill, onClose, onOpenPoints = null, flowId = 'revoke-device', keyPrefix = 'revoke', inputName = 'mnemonic', placeholderKey = 'circle.enroll.mnemonic_placeholder', needs = null }) {
  const FLOW = householdManifest.flows.find((f) => f.id === flowId);
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const [inst, setInst] = useState(null);
  const [phrase, setPhrase] = useState('');
  const [choices, setChoices] = useState({});   // a pick's choices (offered, never filled)
  const [picked, setPicked] = useState({});
  const runnerRef = useRef(null);
  const givenRef = useRef({});   // the input each step got: after "I was the only one in these" the retire runs again with it
  // a run in progress: the screen says it is working and offers nothing to press until the answer comes (web parity)
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!visible || typeof callSkill !== 'function') return;
    const runner = createFlowRunner({ ops: OPS, callSkill: (opId, args) => callSkill('household', opId, args) });
    runnerRef.current = runner;
    givenRef.current = {};
    setBusy(false);
    let alive = true;
    runner.start(FLOW, { needs: needs ?? {} })
      .then((r) => { if (alive) { setInst(r); setPhrase(''); } })
      .catch(() => { if (alive) onClose?.(); });
    return () => { alive = false; runnerRef.current = null; };
  }, [visible, callSkill, deviceId, flowId]); // eslint-disable-line react-hooks/exhaustive-deps

  const view = visible && inst ? renderFlow(FLOW, inst, { ops: OPS }) : null;
  useEffect(() => {
    let alive = true;
    ceremonyChoices(view?.form ?? null, makePickerFetcher(callSkill, 'household', t))
      .then((c) => { if (alive) { setChoices(c); setPicked({}); } });
    return () => { alive = false; };
  }, [inst]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!visible) return null;
  const outcome = inst?.steps?.ceremony?.outcome;
  const finish = () => { setInst(null); onClose?.(); };

  const submit = () => {
    const runner = runnerRef.current;
    if (!runner || !inst) return;
    const fed = { [inputName]: phrase, ...picked, ...(deviceId ? { deviceId } : {}) };
    if (inst?.awaiting?.step) givenRef.current[inst.awaiting.step] = fed;
    setBusy(true);
    runner.resume(FLOW, inst, { input: fed })
      .then((r) => { setBusy(false); setInst(r); })
      .catch(() => { setBusy(false); finish(); });
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={finish}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <Text style={styles.title}>{t(`circle.${keyPrefix}.title`)}</Text>
          {busy ? (
            <Text style={styles.body} testID="flow-working">{t(flowWorkingKey(FLOW, inst))}</Text>
          ) : view?.status === 'awaiting-input' ? (
            <View>
              <Text style={styles.body}>{t(`circle.${keyPrefix}.body`)}</Text>
              <ThemedTextInput
                style={styles.input}
                placeholder={t(placeholderKey)}
                placeholderTextColor={theme.color.inkSoft}
                multiline autoCapitalize="none" autoCorrect={false} autoComplete="off"
                value={phrase} onChangeText={setPhrase}
                testID="revoke-mnemonic"
              />
              {Object.entries(choices).map(([name, list]) => (
                <View key={name} style={styles.row}>
                  {list.map((c) => (
                    <Btn key={c.id} variant={picked[name] === c.id ? 'primary' : 'quiet'} label={c.label} onPress={() => setPicked((p) => ({ ...p, [name]: c.id }))} testID={`ceremony-pick-${name}-${c.id}`} />
                  ))}
                </View>
              ))}
              <View style={styles.row}>
                <Btn variant="primary" label={t(`circle.${keyPrefix}.submit`)} onPress={submit} testID="revoke-submit" />
                <Btn variant="ghost" label={t('circle.confirm.cancel', { defaultValue: 'Annuleren' })} onPress={() => { runnerRef.current?.cancel(inst); finish(); }} />
              </View>
            </View>
          ) : view ? (
            <View>
              <Text style={styles.body}>
                {ceremonyOutcomeText({ keyPrefix, outcome, out: inst?.steps?.ceremony?.out, t })}
              </Text>
              {(() => {
                // a retire the restore's hold stopped offers what the restore's finish screen offers (one op, one reading):
                // the circles the person was alone in, and the missing connection point (web parity)
                const { alone, noPoint } = ceremonyHeldChoices({ outcome, out: inst?.steps?.ceremony?.out, t });
                return (
                  <View>
                    {noPoint ? <Text style={styles.body} testID="ceremony-no-point">{t(noPoint.lineKey)}</Text> : null}
                    {noPoint && typeof onOpenPoints === 'function' ? (
                      <Btn variant="primary" label={t(noPoint.buttonKey)} testID="ceremony-add-point" onPress={() => { finish(); onOpenPoints(); }} />
                    ) : null}
                    {alone ? <Text style={styles.body}>{t(alone.lineKey, alone.lineParams)}</Text> : null}
                    {alone ? (
                      <Btn variant="primary" label={t(alone.buttonKey)} testID="ceremony-alone" onPress={() => {
                        // the retire again, by itself, with the phrase given (web parity)
                        const runner = runnerRef.current; if (!runner) return finish();
                        setBusy(true);
                        confirmAloneIn(callSkill, alone.ids).then(() => replayFlow(runner, FLOW, { needs: needs ?? {}, given: givenRef.current }))
                          .then((r) => { setBusy(false); setInst(r); }).catch(() => { setBusy(false); finish(); });
                      }} />
                    ) : null}
                  </View>
                );
              })()}
              <View style={styles.row}>
                {!ceremonyFinished(outcome) ? (
                  <Btn
                    label={t('circle.enroll.retry')}
                    onPress={() => {
                      const runner = runnerRef.current;
                      if (!runner) return finish();
                      // the phrase typed stays: a retry asks for it again only if the person changes it
                      runner.start(FLOW, { needs: needs ?? {} }).then((r) => setInst(r)).catch(() => finish());
                    }}
                  />
                ) : null}
                <Btn variant="ghost" label={t('common.close', { defaultValue: 'Sluiten' })} onPress={finish} testID="revoke-close" />
              </View>
            </View>
          ) : null}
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
  input: { borderWidth: 1, borderColor: theme.color.line, borderRadius: 8, padding: 8, color: theme.color.ink, marginBottom: 8, minHeight: 72, textAlignVertical: 'top' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 8 },
});
