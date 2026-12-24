/**
 * The phone's shared parts besides the window (PartWindow.js): the header, the section label, the row that opens
 * something and the empty line, the twins of web's paintHeader, sectionLabel, openRow and emptyLine
 * (web/v2/uiParts.js). What each is comes from src/v2/uiParts.js, the look from partStyles.js. Paint only.
 */
import React, { useMemo } from 'react';
import { View, Text, Pressable } from 'react-native';
import { useTheme } from './themeContext.js';
import { partStyles } from './partStyles.js';
import Btn from './Btn.js';
import { ROW_OPENS_MARK, BACK_MARK, headerParts } from '../../../../basis/src/v2/uiParts.js';

const useParts = () => { const theme = useTheme(); return useMemo(() => partStyles(theme), [theme]); };

/** The header: an optional back link named for the place it returns to, the title on one line, at most one button. */
export function ScreenHeader({ back = null, title = '', button = null, testID = 'screen-header' }) {
  const s = useParts().header;
  const p = headerParts({ back, title, button });
  return (
    <View style={s.box} testID={testID}>
      {p.back ? (
        <Pressable style={s.back} onPress={p.back.onBack} accessibilityRole="button" testID={`${testID}-back`}>
          <Text style={s.backText}>{`${BACK_MARK} ${p.back.label}`}</Text>
        </Pressable>
      ) : null}
      <View style={s.row}>
        <Text style={s.title} numberOfLines={1} accessibilityRole="header">{p.title}</Text>
        {p.button ? <Btn variant={p.button.variant} label={p.button.label} onPress={p.button.onPress} testID={`${testID}-button`} /> : null}
      </View>
    </View>
  );
}

/** A section label: small grey capitals. */
export function SectionLabel({ children }) {
  return <Text style={useParts().label}>{children}</Text>;
}

/** A row a tap opens: its words, an optional grey second line, and "›" at the end. */
export function OpenRow({ label, sub = null, onOpen, testID }) {
  const s = useParts().row;
  return (
    <Pressable style={s.box} onPress={onOpen} accessibilityRole="button" testID={testID}>
      <View style={s.words}>
        <Text style={s.label}>{label}</Text>
        {sub ? <Text style={s.sub}>{sub}</Text> : null}
      </View>
      <Text style={s.mark} importantForAccessibility="no" accessibilityElementsHidden>{ROW_OPENS_MARK}</Text>
    </Pressable>
  );
}

/** The line an empty place shows: grey, upright, no dash. */
export function EmptyLine({ children }) {
  return <Text style={useParts().empty}>{children}</Text>;
}
