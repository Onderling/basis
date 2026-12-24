/**
 * THE INTRODUCTION, painted on the phone: one card per screen from the shared model (`basis/src/v2/introDeck.js`),
 * "Next" (the last card: "Get started") and "Skip". Paint only: which card, its words and its buttons come from the
 * model; the host decides what closing means (Today again). Web twin: basis/web/v2/introDeck.js.
 */
import React, { useMemo, useState, useEffect } from 'react';
import { Modal, View, Text, ScrollView, StyleSheet, Switch } from 'react-native';
import { useTheme, useLookChoice } from './themeContext.js';
import Btn from './Btn.js';
import { useSheetCap, SHEET_SCROLL } from './sheetCap.js';
import { t } from '../../core/localisation.js';
import { introStep, introNext } from '../../../../basis/src/v2/introDeck.js';

export default function IntroDeckModal({ visible = false, onClose } = {}) {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const sheetCap = useSheetCap(0.85);
  const [index, setIndex] = useState(0);
  // the look card's choice (shared lookChoiceModel, through the theme context: a pick repaints at once)
  const look = useLookChoice();
  // a deck opened again starts at its first card
  useEffect(() => { if (visible) setIndex(0); }, [visible]);
  if (!visible) return null;
  const step = introStep(index);
  const next = () => {
    const n = introNext(index);
    if (n === null) onClose?.(); else setIndex(n);
  };
  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => onClose?.()}>
      <View style={styles.backdrop}>
        <View style={[styles.card, sheetCap]} testID="intro-deck">
          <ScrollView style={SHEET_SCROLL} contentContainerStyle={styles.body}>
            <Text style={styles.position} testID="intro-deck-position">{t('circle.introDeck.position', { at: step.position.at, of: step.position.of })}</Text>
            <Text style={styles.title} testID={`intro-deck-card-${step.id}`}>{t(step.titleKey)}</Text>
            <Text style={styles.text}>{t(step.bodyKey)}</Text>
            {step.choice === 'look' ? <LookChoice look={look} styles={styles} theme={theme} /> : null}
            <Btn variant="primary" onPress={next} testID="intro-deck-next" label={t(step.nextKey)} style={styles.btnAt} />
            {/* "Skip" under each card but the last (there "Get started" already leaves) */}
            {!step.isLast ? <Btn variant="ghost" onPress={() => onClose?.()} testID="intro-deck-skip" label={t(step.skipKey)} style={styles.btnAt} /> : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

/** The look card's choice (web twin: paintLookChoice in basis/web/v2/introDeck.js): three looks, the evening switch,
 *  light or dark; the lit one is the filled button. */
function LookChoice({ look, styles, theme }) {
  const m = look.model;
  const row = (items, onPick, prefix) => (
    <View style={styles.group} accessibilityRole="radiogroup">
      {items.map((it) => (
        <Btn key={it.id} variant={it.lit ? 'primary' : 'quiet'} onPress={() => onPick(it.id)}
          testID={`intro-deck-${prefix}-${it.id}`} label={t(it.labelKey)} />
      ))}
    </View>
  );
  return (
    <View style={styles.choice} testID="intro-deck-look-choice">
      {row(m.looks, look.onLook, 'look')}
      <View style={styles.evening}>
        <View style={styles.eveningWords}>
          <Text style={styles.eveningLabel}>{t(m.evening.labelKey)}</Text>
          <Text style={styles.sub}>{t(m.evening.subKey)}</Text>
        </View>
        <Switch /* sets: param:display.lookEvening — follows the person */ value={m.evening.on} onValueChange={(v) => look.onEvening(v)}
          trackColor={{ true: theme.color.accent, false: theme.color.trackOff }} thumbColor={theme.color.white} testID="intro-deck-evening" />
      </View>
      <Text style={styles.sub}>{t(m.modeKey)}</Text>
      {row(m.modes, look.onMode, 'mode')}
    </View>
  );
}

const makeStyles = (theme) => StyleSheet.create({
  choice: { gap: 10 },
  group: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  evening: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  eveningWords: { flex: 1 },
  eveningLabel: { fontSize: 16, fontWeight: '700', color: theme.color.ink },
  sub: { fontSize: 14, color: theme.color.inkSoft },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 16 },
  card: { backgroundColor: theme.color.card, borderRadius: 12, padding: 20 },
  body: { gap: 12 },
  position: { fontSize: 13, color: theme.color.inkSoft },
  title: { fontSize: 20, fontWeight: '700', color: theme.color.ink },
  text: { fontSize: 16, lineHeight: 23, color: theme.color.ink },
  btnAt: { alignSelf: 'flex-start' },
});
