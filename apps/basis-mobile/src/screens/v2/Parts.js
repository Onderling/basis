/**
 * The phone's shared parts besides the window (PartWindow.js): the header, the section label, the row that opens
 * something, the menu row, the empty line and the short choice, the twins of web's paintHeader, sectionLabel, openRow, emptyLine and
 * shortChoice (web/v2/uiParts.js). What each is comes from src/v2/uiParts.js, the look from partStyles.js. Paint only.
 */
import React, { useMemo } from 'react';
import { View, Text, Pressable, ScrollView } from 'react-native';
import { useTheme } from './themeContext.js';
import { partStyles, settingsSearchStyles } from './partStyles.js';
import ThemedTextInput from './ThemedTextInput.js';
import Btn from './Btn.js';
import { ROW_OPENS_MARK, FOLD_MARK, backText, headerParts, tabHeadParts, isShortChoice, menuRowParts, CIRCLE_TABS_LOOK } from '../../../../basis/src/v2/uiParts.js';

const useParts = () => { const theme = useTheme(); return useMemo(() => partStyles(theme), [theme]); };

/** The header: an optional back link named for the place it returns to, the title on one line, at most one button.
 *  `backTestID` / `buttonTestID` keep a screen's own ids on those two (its walks find them by those). */
export function ScreenHeader({ back = null, title = '', button = null, testID = 'screen-header', backTestID = null, buttonTestID = null }) {
  const s = useParts().header;
  const p = headerParts({ back, title, button });
  return (
    <View style={s.box} testID={testID}>
      {p.back ? (
        <Pressable style={s.back} onPress={p.back.onBack} accessibilityRole="button" testID={backTestID ?? `${testID}-back`}>
          <Text style={s.backText}>{backText(p.back.label)}</Text>
        </Pressable>
      ) : null}
      <View style={s.row}>
        <Text style={s.title} numberOfLines={1} accessibilityRole="header">{p.title}</Text>
        {p.button ? <Btn variant={p.button.variant} label={p.button.label} accessibilityLabel={p.button.a11yLabel} onPress={p.button.onPress} testID={buttonTestID ?? `${testID}-button`} /> : null}
      </View>
    </View>
  );
}

/**
 * The tab head: every tab's top line (TAB_HEAD_LOOK, src/v2/uiParts.js), the title and at most one quiet button on the
 * line of the fixed persona and settings buttons. The tab's page starts it at `tabPageTop` (partStyles.js), the
 * buttons' own top, so the line is the same on every tab. `children` hang under the line (Today's pages, a list's name
 * filter). The twin of web's paintTabHead.
 */
export function TabHead({ title = '', button = null, testID = 'tab-head', titleTestID = null, buttonTestID = null, children = null }) {
  const s = useParts().tabHead;
  const p = tabHeadParts({ title, button });
  return (
    <View style={s.box} testID={testID}>
      <View style={s.row}>
        <Text style={s.title} numberOfLines={1} accessibilityRole="header" testID={titleTestID ?? `${testID}-title`}>{p.title}</Text>
        {p.button ? <Btn variant="quiet" label={p.button.label} accessibilityLabel={p.button.a11yLabel} onPress={p.button.onPress} style={s.button} testID={buttonTestID ?? `${testID}-button`} /> : null}
      </View>
      {children}
    </View>
  );
}

/**
 * A circle's tabs under its title (CIRCLE_TABS_LOOK): ordinary letters, one line each, never shrunk. While they fit they
 * share the row; when they do not (five at a large text size) the row scrolls sideways. A tap on the open tab calls
 * `onTab` too (it re-reads that tab); `label` names the row for a screen reader. The twin of web's paintTabs.
 */
export function CircleTabs({ tabs = [], active = null, onTab, label = undefined, testID = 'circle-tabs', tabTestID = (id) => `${testID}-${id}` }) {
  const s = useParts().tabs;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.row} contentContainerStyle={s.content}
      accessibilityRole="tablist" accessibilityLabel={label} testID={testID}>
      {tabs.map((tab) => {
        const on = tab.id === active;
        return (
          <Pressable key={tab.id} style={[s.tab, on && s.tabOn]} onPress={() => onTab?.(tab.id)} accessibilityRole="tab"
            accessibilityState={{ selected: on }} testID={tabTestID(tab.id)}>
            <Text style={[s.text, on && s.textOn]} numberOfLines={CIRCLE_TABS_LOOK.lines}>{tab.label}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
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

/**
 * A fold (FOLD_LOOK): one line that opens a group of rows, closed unless `open`; the host keeps which are open, so a
 * re-render keeps them. The web twin is `paintFold` (web/v2/uiParts.js).
 */
export function Fold({ label, open = false, onToggle, children, testID }) {
  const s = useParts().fold;
  return (
    <View testID={testID}>
      <Pressable style={s.head} onPress={() => onToggle?.(!open)} accessibilityRole="button" accessibilityState={{ expanded: !!open }} testID={testID ? `${testID}-head` : undefined}>
        <Text style={s.mark}>{open ? FOLD_MARK.open : FOLD_MARK.closed}</Text>
        <Text style={s.headText}>{label}</Text>
      </Pressable>
      {open ? <View style={s.body}>{children}</View> : null}
    </View>
  );
}

/** The line an empty place shows: grey, upright, no dash. */
export function EmptyLine({ children }) {
  return <Text style={useParts().empty}>{children}</Text>;
}

/**
 * "Find a setting" (the twin of web's settingsSearchField): the field, and under it the shared search's results, each
 * a row that opens with its place as the grey line, or the quiet line when nothing is found. `results` null = no
 * search (the screen shows its own rows). The words come from the screen; what is found from src/v2/settingsSearch.js.
 */
export function SettingsSearchField({ value, onChange, placeholder, results = null, noneText, labelOf, onChoose, testID = 'settings-search' }) {
  const theme = useTheme();
  const s = useMemo(() => settingsSearchStyles(theme), [theme]);
  return (
    <View testID={`${testID}-box`}>
      <ThemedTextInput style={s.field} value={value} onChangeText={onChange} placeholder={placeholder} accessibilityLabel={placeholder}
        autoCorrect={false} autoCapitalize="none" returnKeyType="search" testID={testID} />
      {results && !results.length ? <Text style={s.none} testID={`${testID}-none`}>{noneText}</Text> : null}
      {(results ?? []).map((r) => (
        <OpenRow key={r.id} label={labelOf(r.labelKey)} sub={r.whereKey ? labelOf(r.whereKey) : null} onOpen={() => onChoose(r)} testID={`${testID}-result-${r.id}`} />
      ))}
    </View>
  );
}

/** The brief mark on the row a result opened (the same on every settings page). */
export function useSettingsFoundStyle() {
  const theme = useTheme();
  return useMemo(() => settingsSearchStyles(theme).found, [theme]);
}
