/**
 * basis-mobile v2 — the phone's drawing of the one list row and the one list header (Circles and Contacts).
 *
 * Web parity: `apps/basis/web/v2/listRow.js`. The row's CONTENT is shared (`src/v2/listRows.js`: name, initial, the
 * line under it, the unread count); this file only draws it, the same way for both lists. What only one list has
 * (a circle's proposals badge and pin, a contact's look-alike tell and former name) comes in as `nameExtra`,
 * `belowName` and `children`, drawn after the shared parts.
 */
import React, { useMemo } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useTheme } from './themeContext.js';
import { PERSONA_BUTTON_SIDE_CLEARANCE } from './fab.js';
import ThemedTextInput from './ThemedTextInput.js';   // every text input's colours come from the theme (lint-themed-inputs)

export const LIST_FACE_SIZE = 40;

/**
 * @param {object} props
 * @param {{key, name, initial, line, unread}} props.row   from `circleRowView` / `contactRowView`
 * @param {React.ReactNode} [props.face]   the face slot; default: the row's initial on `tint`
 * @param {string} [props.tint]            the initial's ground (a circle's tint)
 * @param {string} [props.unreadLabel]
 */
export function ListRow({ row, face = null, tint = null, unreadLabel = null, onPress, onLongPress, style = null, testID, unreadTestID, nameExtra = null, belowName = null, lineLines = 1, children = null }) {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  return (
    <Pressable
      style={[styles.row, style]}
      accessibilityRole="button"
      onPress={onPress}
      onLongPress={onLongPress}
      testID={testID}
    >
      {face ?? (
        <View style={[styles.face, tint ? { backgroundColor: tint } : null]} accessibilityElementsHidden>
          <Text style={styles.initial}>{row.initial}</Text>
        </View>
      )}
      <View style={styles.body}>
        <Text style={[styles.name, row.unread > 0 && styles.nameUnread]}>
          {row.name}
          {nameExtra}
        </Text>
        {belowName}
        {row.line ? <Text style={styles.line} numberOfLines={lineLines}>{row.line}</Text> : null}
      </View>
      {row.unread > 0 ? (
        <View style={styles.unread} accessibilityLabel={unreadLabel ?? undefined} testID={unreadTestID}>
          <Text style={styles.unreadText}>{String(row.unread)}</Text>
        </View>
      ) : null}
      {children}
    </Pressable>
  );
}

/**
 * The list's header: the title and the add buttons on one line, the name filter under them (absent `filterHint`:
 * no field, an empty list has nothing to find).
 */
export function ListHeader({ title, actions = [], filterHint = null, query = '', onQuery, filterTestID }) {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  return (
    <View style={styles.head}>
      <View style={styles.headTop}>
        <Text style={styles.title}>{title}</Text>
        {actions.length ? (
          <View style={styles.acts}>
            {actions.map((a) => (
              <Pressable key={a.testID} style={styles.add} onPress={a.onPress} accessibilityRole="button" testID={a.testID}>
                <Text style={styles.addText}>{a.label}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
      </View>
      {filterHint ? (
        <ThemedTextInput
          style={styles.filter}
          value={query}
          onChangeText={onQuery}
          placeholder={filterHint}
          accessibilityLabel={filterHint}
          placeholderTextColor={theme.color.inkSoft}
          autoCapitalize="none"
          autoCorrect={false}
          clearButtonMode="while-editing"
          testID={filterTestID}
        />
      ) : null}
    </View>
  );
}

const makeStyles = (theme) => StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderWidth: 1, borderColor: theme.color.line, borderRadius: theme.radius?.md ?? 8, backgroundColor: theme.color.card, position: 'relative' },
  face: { width: LIST_FACE_SIZE, height: LIST_FACE_SIZE, borderRadius: LIST_FACE_SIZE / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.color.line },
  initial: { fontSize: 17, fontWeight: '600', color: theme.color.onTint ?? theme.color.ink },
  body: { flex: 1, minWidth: 0 },
  name: { fontSize: 15, fontWeight: '600', color: theme.color.ink },
  nameUnread: { fontWeight: '800' },
  line: { fontSize: 12, color: theme.color.inkSoft, marginTop: 2 },
  unread: { minWidth: 22, height: 22, paddingHorizontal: 6, borderRadius: 11, backgroundColor: theme.color.accent, alignItems: 'center', justifyContent: 'center' },
  unreadText: { color: theme.color.white, fontSize: 12, fontWeight: '700' },
  head: { marginBottom: 12, gap: 10 },
  headTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingRight: PERSONA_BUTTON_SIDE_CLEARANCE },
  title: { fontFamily: theme.font.serif, fontSize: 22, fontWeight: '600', color: theme.color.ink, flexShrink: 1 },
  acts: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'flex-end', flexShrink: 1 },
  add: { paddingVertical: 7, paddingHorizontal: 12, borderRadius: theme.radius?.md ?? 8, borderWidth: 1, borderColor: theme.color.accent },
  addText: { fontSize: 13, fontWeight: '600', color: theme.color.accent },
  filter: { fontSize: 14, paddingVertical: 9, paddingHorizontal: 12, borderWidth: 1, borderColor: theme.color.line, borderRadius: theme.radius?.md ?? 8, color: theme.color.ink, backgroundColor: theme.color.card },
});
