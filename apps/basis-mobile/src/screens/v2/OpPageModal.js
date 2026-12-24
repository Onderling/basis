/**
 * OpPageModal — the mobile paint of an op's PAGE: a form built from the op's declared params.
 *
 * The sibling of web's `openPagePanel` simple mode (`apps/basis/src/web/pagePanel.js`), over the SAME
 * shared pieces: `buildFormSpec` turns the manifest params into fields, `validateAndCoerce` turns what
 * was typed into args, and the waist (`callSkill`) runs the op. The shell only paints: no gate, no
 * projection, no verb here. Until this existed an argument-taking op on mobile pointed at "In chat:
 * /slash" — and a device with no circle has no chat, so such an op could not be run at all.
 */
import React, { useMemo, useState } from 'react';
import { Modal, View, Text, Pressable, ScrollView, StyleSheet } from 'react-native';
import { buildFormSpec, validateAndCoerce } from '../../../../basis/src/forms/buildFormSpec.js';
import { useTheme } from './themeContext.js';
import { t } from '../../core/localisation.js';
import { replyErrorText } from '../../../../basis/src/v2/refusal.js';
import { pickSubmits } from '../../../../basis/src/forms/pickerChoices.js';
import { useSheetCap, SHEET_SCROLL } from './sheetCap.js';
import ThemedTextInput from './ThemedTextInput.js';   // every text input's colours come from the theme (lint-themed-inputs)

export default function OpPageModal({ visible, appOrigin, op, callSkill, onClose, onDispatched,
  // a form already decided by the shared `opFormOrRun` (what is known filled in), and the choices its pickers offer
  spec: given = null, choices = null }) {
  const sheetCap = useSheetCap(0.85);   // the card's cap in window pixels (sheetCap.js)
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const spec = useMemo(() => given ?? (op ? buildFormSpec({
    opParams: Array.isArray(op.params) ? op.params : [], missing: [], prefilledArgs: {}, opId: op.id, appOrigin,
  }) : null), [given, op, appOrigin]);
  const [values, setValues] = useState({});
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  if (!visible || !op || !spec) return null;
  // a pick sends the form when it is the last open question (every other required field filled); else it selects
  // (web twin: domForm)
  const pickSends = (name, id) => pickSubmits(spec, { ...values, [name]: id }, name);

  // what is known rides along (a field the form shows read-only)
  const known = Object.fromEntries(spec.fields.filter((f) => f.readOnly && f.value !== undefined).map((f) => [f.name, f.value]));
  const submit = async (picked = {}) => {
    const v = validateAndCoerce(spec, { ...known, ...values, ...picked });
    if (v.errors?.length) { setStatus(v.errors.map((e) => `${e.field}: ${e.message}`).join(' · ')); return; }
    setBusy(true); setStatus('');
    try {
      const reply = await callSkill?.(appOrigin, op.id, v.args);
      // a code ('admin-only') is never what a person reads: its sentence, through the one refusal wording (web twin: pagePanel)
      if (reply?.ok === false) { setStatus(replyErrorText(reply, t) || '✗'); return; }
      onDispatched?.(reply);
      setValues({}); onClose?.();
    } catch (err) {
      setStatus(String(err?.message ?? err));
    } finally { setBusy(false); }
  };

  const title = op.surfaces?.page?.title ?? `${appOrigin}:${op.id}`;
  const hint = op.surfaces?.chat?.hint ?? op.description ?? null;
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={[styles.card, sheetCap]} testID="op-page-modal">
          <Text style={styles.title}>{title}</Text>
          {hint ? <Text style={styles.hint}>{hint}</Text> : null}
          <ScrollView style={[styles.fields, SHEET_SCROLL]} keyboardShouldPersistTaps="handled">
            {spec.fields.map((f) => (f.readOnly && f.value !== undefined ? (
              <View key={f.name} style={styles.field}>
                <Text style={styles.label}>{f.labelKey ? t(f.labelKey) : f.name}</Text>
                <Text style={styles.hint} testID={`op-page-known-${f.name}`}>{String(f.value)}</Text>
              </View>
            ) : f.pickerSource && choices?.[f.name]?.length ? (
              // a pick: one button per choice; a tap is the answer (single pick, as the web form)
              <View key={f.name} style={styles.field}>
                <Text style={styles.label}>{f.labelKey ? t(f.labelKey) : f.name}</Text>
                {choices[f.name].map((c) => {
                  const on = values[f.name] === c.id;
                  return (
                    <Pressable key={c.id} style={[styles.btnGhost, on ? styles.pickOn : null]} disabled={busy}
                      accessibilityState={{ selected: on }}
                      onPress={() => (pickSends(f.name, c.id) ? submit({ [f.name]: c.id }) : setValues((cur) => ({ ...cur, [f.name]: c.id })))}
                      testID={`op-page-pick-${f.name}-${c.id}`}>
                      <Text style={styles.btnGhostText}>{c.label}</Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : (
              <View key={f.name} style={styles.field}>
                {/* a declared label is what a person reads; the programme name only where none is declared */}
                <Text style={styles.label}>{f.labelKey ? t(f.labelKey) : `${f.name}${f.required ? ' *' : ''}${f.choices ? ` (${f.choices.join(' | ')})` : ''}`}</Text>
                <ThemedTextInput
                  style={styles.input}
                  value={values[f.name] ?? ''}
                  placeholder={f.placeholder ?? (f.labelKey ? '' : (f.kind === 'boolean' ? 'true / false' : f.kind))}
                  placeholderTextColor={theme.color.inkSoft}
                  autoCapitalize="none"
                  keyboardType={f.kind === 'number' ? 'numeric' : 'default'}
                  onChangeText={(text) => setValues((cur) => ({ ...cur, [f.name]: text }))}
                  testID={`op-page-field-${f.name}`}
                />
                {f.hint ? <Text style={styles.hint}>{f.hint}</Text> : null}
              </View>
            )))}
          </ScrollView>
          {status ? <Text style={styles.status}>{status}</Text> : null}
          <View style={styles.actions}>
            <Pressable style={styles.btnGhost} onPress={onClose} disabled={busy}>
              <Text style={styles.btnGhostText}>{t('circle.advanced.cancel')}</Text>
            </Pressable>
            <Pressable style={styles.btn} onPress={() => submit()} disabled={busy} testID="op-page-submit">
              <Text style={styles.btnText}>{t('circle.advanced.submit')}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const makeStyles = (theme) => StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 18 },
  card: { backgroundColor: theme.color.card, borderRadius: 10, padding: 18 },
  title: { color: theme.color.ink, fontSize: 17, fontWeight: '600', marginBottom: 6 },
  hint: { color: theme.color.inkSoft, fontSize: 13, marginBottom: 8 },
  fields: { flexGrow: 0 },
  field: { marginBottom: 10 },
  label: { color: theme.color.ink, fontSize: 13, marginBottom: 4 },
  input: { borderWidth: 1, borderColor: theme.color.line, borderRadius: 8, padding: 10, color: theme.color.ink },
  status: { color: theme.color.ink, fontSize: 13, marginTop: 6 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 12 },
  btn: { backgroundColor: theme.color.accent, borderRadius: 8, paddingVertical: 10, paddingHorizontal: 16 },
  btnText: { color: theme.color.accentContrast, fontWeight: '600' },
  btnGhost: { borderRadius: 8, paddingVertical: 10, paddingHorizontal: 16 },
  btnGhostText: { color: theme.color.inkSoft, fontWeight: '600' },
  pickOn: { borderWidth: 1, borderColor: theme.color.accent },   // the chosen row, where a pick selects
});
