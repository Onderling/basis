/**
 * AddWindow — the lists' "+ Add" window on the phone (Circles and Contacts), painted from the one declaration
 * (`addWindowFor`, src/v2/addWindows.js) with the shared window part (PartWindow). Web twin: web/v2/addWindow.js.
 * Paint only: what a row opens, what a pasted text becomes and what Scan opens are the host's (`onRow`, `onText`,
 * `onScan`).
 *
 * Contacts' field: the sentence above it, "Scan a code" (quiet), the field, then one primary "Add", grey until something
 * is in the field. A text the router does not take for this field is said in the window and stays in the field.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { View, Text } from 'react-native';
import { t } from '../../core/localisation.js';
import { useTheme } from './themeContext.js';
import PartWindow from './PartWindow.js';
import { OpenRow } from './Parts.js';
import Btn from './Btn.js';
import ThemedTextInput from './ThemedTextInput.js';   // every text input's colours come from the theme (lint-themed-inputs)
import { addFieldReady, addFieldVerdict } from '../../../../basis/src/v2/addWindows.js';

/** The declared rows as rows that open something (also the empty Circles list's two choices). */
export function AddRows({ decl, onRow }) {
  return (decl?.rows ?? []).map((r) => (
    <OpenRow key={r.id} label={t(r.labelKey)} sub={r.subKey ? t(r.subKey) : null} onOpen={() => onRow?.(r)} testID={`add-${decl.id}-${r.id}`} />
  ));
}

export default function AddWindow({ decl, visible, onClose, onRow, onText = null, onScan = null }) {
  const theme = useTheme();
  const s = useMemo(() => makeStyles(theme), [theme]);
  const [text, setText] = useState('');
  const [sayKey, setSayKey] = useState(null);
  useEffect(() => { if (!visible) { setText(''); setSayKey(null); } }, [visible]);
  if (!decl) return null;
  const f = decl.field;
  const take = () => {
    const v = addFieldVerdict(text, f.for);
    if (v.kind === 'empty') return;
    if (v.kind === 'say') { setSayKey(v.sayKey); return; }
    onClose?.();
    onText?.({ text: v.text, route: v.route });
  };
  return (
    <PartWindow visible={visible} title={t(decl.titleKey)} onClose={onClose} testID={`add-window-${decl.id}`}>
      {f ? (
        <View style={s.field}>
          <Text style={s.lead}>{t(f.leadKey)}</Text>
          {f.scanKey && typeof onScan === 'function' ? (
            // the scanner is a window of its own: this one closes first
            <Btn variant="quiet" label={t(f.scanKey)} style={s.wide} onPress={() => { onClose?.(); onScan(); }} testID={`add-${decl.id}-scan`} />
          ) : null}
          <ThemedTextInput
            style={s.input}
            value={text}
            onChangeText={(v) => { setText(v); setSayKey(null); }}
            placeholder={t(f.hintKey)}
            accessibilityLabel={t(f.hintKey)}
            placeholderTextColor={theme.color.inkSoft}
            autoCapitalize="none"
            autoCorrect={false}
            onSubmitEditing={take}
            testID={`add-${decl.id}-input`}
          />
          {sayKey ? <Text style={s.say} accessibilityRole="alert" testID={`add-${decl.id}-say`}>{t(sayKey)}</Text> : null}
          <Btn variant="primary" label={t(f.submitKey)} disabled={!addFieldReady(text)} style={s.wide} onPress={take} testID={`add-${decl.id}-submit`} />
        </View>
      ) : null}
      <AddRows decl={decl} onRow={(r) => { onClose?.(); onRow?.(r); }} />
    </PartWindow>
  );
}

const makeStyles = (theme) => ({
  field: { gap: 10, marginBottom: 6 },
  lead: { fontSize: 14, color: theme.color.inkSoft },
  wide: { alignSelf: 'stretch', alignItems: 'center' },
  input: { fontSize: 14, paddingVertical: 10, paddingHorizontal: 12, borderWidth: 1, borderColor: theme.color.line, borderRadius: theme.radius?.md ?? 8, color: theme.color.ink, backgroundColor: theme.color.card },
  say: { fontSize: 13, color: theme.color.danger ?? theme.color.ink },
});
