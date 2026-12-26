/**
 * The phone's shared parts besides the window (PartWindow.js): the header, the section label, the row that opens
 * something, the menu row, the empty line and the short choice, the twins of web's paintHeader, sectionLabel, openRow, emptyLine and
 * shortChoice (web/v2/uiParts.js). What each is comes from src/v2/uiParts.js, the look from partStyles.js. Paint only.
 */
import React, { useMemo } from 'react';
import { View, Text, Pressable } from 'react-native';
import { useTheme } from './themeContext.js';
import { partStyles } from './partStyles.js';
import Btn from './Btn.js';
import { ROW_OPENS_MARK, BACK_MARK, headerParts, isShortChoice, menuRowParts } from '../../../../basis/src/v2/uiParts.js';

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

/**
 * A menu row, inside the window (the twin of web's menuRow): its words, an optional grey line, then "›" for a row that
 * opens a place, or its own text button (`pin`: "Pin to +"). Leave in the danger colour; a row that cannot be used yet
 * grey and not pressable, its line saying why. What each of these is: `menuRowParts` (src/v2/uiParts.js).
 */
export function MenuRow({ label, sub = null, opens = false, danger = false, disabled = false, reason = null, pin = null, onPress, testID, pinTestID }) {
  const all = useParts();
  const s = all.row;
  const m = all.menu;
  const p = menuRowParts({ label, sub, opens, danger, disabled, reason, pin });
  return (
    <View style={m.line}>
      <Pressable style={m.press} onPress={p.live ? onPress : undefined} disabled={!p.live} accessibilityRole="button"
        accessibilityState={{ disabled: !p.live }} testID={testID}>
        <View style={s.words}>
          <Text style={[s.label, m.tone[p.tone]]}>{p.label}</Text>
          {p.sub ? <Text style={s.sub}>{p.sub}</Text> : null}
        </View>
        {p.mark ? <Text style={s.mark} importantForAccessibility="no" accessibilityElementsHidden>{p.mark}</Text> : null}
      </Pressable>
      {p.pin ? <Btn variant="ghost" label={p.pin.label} onPress={p.pin.onPin} testID={pinTestID} /> : null}
    </View>
  );
}

/**
 * The short choice (the fifth part): a row of small round shapes, the chosen one filled, for two to SHORT_CHOICE_MAX
 * options; a tap on another calls `onPick(value)`. Nothing for a choice that is not short (a row opening its list is).
 * Web twin: shortChoice (web/v2/uiParts.js).
 */
export function ShortChoice({ options, value, label = '', onPick, testID }) {
  const s = useParts().pick;
  if (!isShortChoice(options)) return null;
  return (
    <View style={s.box} accessibilityRole="radiogroup" accessibilityLabel={label} testID={testID}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable key={String(o.value)} style={[s.one, on && s.oneOn]} accessibilityRole="radio" accessibilityState={{ checked: on }}
            onPress={() => { if (!on) onPick?.(o.value); }} testID={testID ? `${testID}-${o.value}` : undefined}>
            <Text style={[s.text, on && s.textOn]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** The line an empty place shows: grey, upright, no dash. */
export function EmptyLine({ children }) {
  return <Text style={useParts().empty}>{children}</Text>;
}
