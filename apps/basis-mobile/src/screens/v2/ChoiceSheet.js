/**
 * ChoiceSheet — a list of choices that rises from the bottom of the screen, every choice painted.
 *
 * Android's alert dialog paints at most three buttons and drops the rest without a word, so a menu or a picker with
 * more choices than that is this sheet, never `Alert.alert` (the fitness test `alertButtonsFitAndroid` refuses the
 * alert). A tap outside the sheet, the back button and the cancel row all close it; a choice closes it, then runs.
 *
 * `choices`: [{ key, label, destructive?, checked?, onPress }]. Paint only: what a choice does is the caller's.
 */
import React, { useMemo } from 'react';
import { Modal, View, Text, Pressable, ScrollView, StyleSheet } from 'react-native';
import { useTheme } from './themeContext.js';
import { useSheetCap, SHEET_SCROLL } from './sheetCap.js';
import { t } from '../../core/localisation.js';

export default function ChoiceSheet({ visible, title = null, note = null, choices = [], onClose, testID = 'choice-sheet' }) {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const sheetCap = useSheetCap(0.8);   // the cap in window pixels: a percentage does not bound a sheet on Android
  const choose = (c) => () => { onClose?.(); c.onPress?.(); };
  return (
    <Modal transparent visible={!!visible} animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} testID={`${testID}-backdrop`}>
        <Pressable style={[styles.sheet, sheetCap]} onPress={() => {}} testID={testID}>
          {title ? <Text style={styles.title}>{title}</Text> : null}
          {note ? <Text style={styles.note}>{note}</Text> : null}
          <ScrollView style={SHEET_SCROLL}>
            {choices.map((c) => (
              <Pressable key={c.key} style={styles.item} onPress={choose(c)} accessibilityRole="button"
                accessibilityState={c.checked ? { checked: true } : undefined} testID={`${testID}-${c.key}`}>
                <Text style={[styles.itemText, c.destructive ? styles.destructive : null]}>{c.checked ? `✓ ${c.label}` : c.label}</Text>
              </Pressable>
            ))}
            <Pressable style={styles.item} onPress={onClose} accessibilityRole="button" testID={`${testID}-cancel`}>
              <Text style={[styles.itemText, styles.cancel]}>{t('circle.contacts.lens.cancel')}</Text>
            </Pressable>
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const makeStyles = (theme) => StyleSheet.create({
  backdrop:    { flex: 1, backgroundColor: 'rgba(0,0,0,0.32)', justifyContent: 'flex-end' },
  sheet:       { backgroundColor: theme.color.card, borderTopLeftRadius: 14, borderTopRightRadius: 14, padding: 8, paddingBottom: 20 },
  title:       { fontSize: 16, fontWeight: '600', color: theme.color.ink, paddingHorizontal: 16, paddingTop: 10 },
  note:        { fontSize: 13, color: theme.color.inkSoft, paddingHorizontal: 16, paddingTop: 6, paddingBottom: 4 },
  item:        { paddingVertical: 14, paddingHorizontal: 16, borderRadius: 8 },
  itemText:    { fontSize: 15, color: theme.color.ink },
  destructive: { color: theme.color.danger },
  cancel:      { color: theme.color.inkSoft },
});
