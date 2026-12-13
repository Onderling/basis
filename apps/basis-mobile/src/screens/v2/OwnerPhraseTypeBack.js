/**
 * basis-mobile — typing the recovery phrase back, and Check my words. Composition and paint only: the op decides
 * (`household.confirmOwnerPhrase` moves this phone off the root when every word is right; `household.restoreOwnerPhrase`
 * with `checkOnly` says whether the words are this person's, without the network), and what is said comes from the
 * shared `ownerPhraseWords.js`, the web's too. The field is cleared after every try; the words go nowhere else.
 *
 * Opened from Vandaag's key card (confirm, once the words are on paper), from My data's reveal (confirm) and from
 * Herstel (check).
 */
import React, { useState } from 'react';
import { View, Text, Pressable, Modal, StyleSheet } from 'react-native';

import ThemedTextInput from './ThemedTextInput.js';
import { theme } from './theme.js';
import { t } from '../../core/localisation.js';
import { typeBackSaid, checkSaid } from '../../../../basis/src/v2/ownerPhraseWords.js';

/**
 * @param {object} p
 * @param {boolean} p.visible
 * @param {'confirm'|'check'} p.mode
 * @param {(app: string, op: string, args: object) => Promise<object>} p.callSkill
 * @param {() => void} p.onClose
 * @param {() => void} [p.onConfirmed]   the words were right and the phone no longer keeps them
 */
export default function OwnerPhraseTypeBack({ visible, mode = 'confirm', callSkill, onClose, onConfirmed }) {
  const [words, setWords] = useState('');
  const [said, setSaid] = useState(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const close = () => { setWords(''); setSaid(null); setDone(false); onClose?.(); };
  const go = async () => {
    if (busy || typeof callSkill !== 'function') return;
    setBusy(true);
    const typed = words;
    setWords('');
    let r = null;
    if (mode === 'check') {
      try { r = await callSkill('household', 'restoreOwnerPhrase', { mnemonic: typed, checkOnly: true }); } catch { r = null; }
      setSaid(t(checkSaid(r)));
    } else {
      try { r = await callSkill('household', 'confirmOwnerPhrase', { mnemonic: typed }); } catch { r = null; }
      const now = typeBackSaid(r);
      setSaid(t(now.key));
      if (now.done) { setDone(true); onConfirmed?.(); }
    }
    setBusy(false);
  };
  return (
    <Modal visible={!!visible} animationType="fade" transparent onRequestClose={close}>
      <Pressable style={styles.backdrop} onPress={close}>
        <Pressable style={styles.card} onPress={(e) => e.stopPropagation()} testID={`owner-phrase-${mode}`}>
          <Text style={styles.title}>{t(mode === 'check' ? 'circle.mydata.check_mnemonic' : 'circle.mydata.mnemonic_title')}</Text>
          {!done ? (
            <>
              <Text style={styles.body}>{t(mode === 'check' ? 'circle.mydata.check_body' : 'circle.mydata.typeback_body')}</Text>
              <ThemedTextInput
                style={styles.field}
                value={words}
                onChangeText={setWords}
                multiline
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="off"
                importantForAutofill="no"
                spellCheck={false}
                placeholder={t('circle.enroll.mnemonic_placeholder')}
                testID={`owner-phrase-${mode}-field`}
              />
            </>
          ) : null}
          {said ? <Text style={styles.said} testID={`owner-phrase-${mode}-said`}>{said}</Text> : null}
          <View style={styles.row}>
            {!done ? (
              <Pressable style={[styles.button, styles.primary]} onPress={go} disabled={busy} testID={`owner-phrase-${mode}-go`}>
                <Text style={styles.primaryLabel}>{t(mode === 'check' ? 'circle.mydata.check_submit' : 'circle.mydata.typeback_confirm')}</Text>
              </Pressable>
            ) : null}
            <Pressable style={styles.button} onPress={close} testID={`owner-phrase-${mode}-close`}>
              <Text style={styles.label}>{t('common.close')}</Text>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 20 },
  card: { backgroundColor: theme.color.paper, borderRadius: theme.radius.md, borderWidth: 1, borderColor: theme.color.line, padding: 18, gap: 12 },
  title: { fontFamily: theme.font.serif, fontSize: 18, fontWeight: '600', color: theme.color.ink },
  body: { fontSize: 13, color: theme.color.inkSoft, lineHeight: 18 },
  field: { minHeight: 96, fontSize: 15, lineHeight: 22, borderWidth: 1, borderColor: theme.color.line, borderRadius: theme.radius.md, padding: 10, textAlignVertical: 'top' },
  said: { fontSize: 14, color: theme.color.ink, lineHeight: 20 },
  row: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  button: { borderWidth: 1, borderColor: theme.color.accent, borderRadius: theme.radius.md, paddingVertical: 8, paddingHorizontal: 14 },
  primary: { backgroundColor: theme.color.accent },
  primaryLabel: { fontSize: 13, fontWeight: '600', color: theme.color.paper },
  label: { fontSize: 13, fontWeight: '600', color: theme.color.accent },
});
