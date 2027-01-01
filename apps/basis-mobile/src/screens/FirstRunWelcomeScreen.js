/**
 * basis-mobile — first-run welcome (5.9b).
 *
 * Shown ONCE on a clean install (no chat identity persisted, no welcome
 * marker set).  Two CTAs:
 *
 *   - "Start"                → caller routes to normal boot; vault
 *                              auto-generates an identity, the launcher
 *                              renders next render.
 *   - "I have a recovery phrase" → the host's `onRestore`: App.js opens
 *                              MnemonicEntryScreen, the restore before
 *                              the first boot.  Only a host that wires
 *                              none gets the restore line instead (the
 *                              same words web shows under its doors:
 *                              Settings, Recovery, Restore).
 *
 * Pure presentation: parent owns the dismiss/restore callbacks so the
 * screen stays trivially testable + reusable in a future Detox flow.
 */
import React, { useState } from 'react';
import { View, Text, Pressable, ScrollView, StyleSheet } from 'react-native';

import { theme } from './v2/theme.js';
// Invariant 8 (batch 6): the FIRST screen a new user sees speaks their language — every string via
// t(), en+nl (`circle.firstRun.*`). The no-pod line reuses `circle.mydata.pod_local_consequence`:
// the same fact My-data states, worded once (the C4b copy), so welcome and settings cannot drift.
import { t } from '../core/localisation.js';
import { FIRST_OPEN_DOORS, FIRST_OPEN_WORDS } from '../../../basis/src/v2/firstOpen.js';

/** What the welcome's bullets say, in order: Vandaag's onboarding lines (what Basis is stands under the title). */
export const WELCOME_LINES = Object.freeze([
  'circle.vandaag.onboarding_intro_1',
  'circle.vandaag.onboarding_intro_2',
  'circle.vandaag.onboarding_intro_3',
]);

/** Each door's testID: "just continue" keeps the old Start's, so the walks' first boot is unchanged. */
const DOOR_TEST_IDS = Object.freeze({ scan: 'first-run-scan', intro: 'first-run-intro', continue: 'first-run-start' });

export default function FirstRunWelcomeScreen({ onStart, onDoor, onRestore } = {}) {
  // The restore before the first boot is MnemonicEntryScreen, routed by App.js through `onRestore`. The restore line
  // renders only when a host wires no handler (a defensive fallback; App.js always wires it).
  const [showRestoreNotice, setShowRestoreNotice] = useState(false);

  const handleRestore = () => {
    if (typeof onRestore === 'function') { onRestore(); return; }
    setShowRestoreNotice(true);
  };

  return (
    <ScrollView contentContainerStyle={styles.root} testID="first-run-welcome">
      <Text style={styles.title}>{t(FIRST_OPEN_WORDS.titleKey)}</Text>
      <Text style={styles.lede}>{t(FIRST_OPEN_WORDS.aboutKey)}</Text>

      {/* the plain lines, the same words Vandaag's first card says (one source): encrypted, no account, what a circle is */}
      <View style={styles.bullets}>
        {WELCOME_LINES.map((k) => <Bullet key={k}>{t(k)}</Bullet>)}
      </View>

      {/* The no-pod truth, stated up front in the SAME words My-data uses (one key, two doors). */}
      <Text style={styles.lede}>{t('circle.mydata.pod_local_consequence')}</Text>

      {/* THE FIRST OPEN's three doors (shared: basis/src/v2/firstOpen.js; web twin: web/v2/firstOpen.js): scan a code,
          the introduction, or just continue. The host boots, then runs what the door asks for. "Just continue" keeps the
          old Start's testID, so every walk that starts here still does. */}
      <Text style={styles.lede}>{t(FIRST_OPEN_WORDS.leadKey)}</Text>
      {FIRST_OPEN_DOORS.map((door) => (
        <Pressable
          key={door.id}
          style={[styles.cta, door.primary ? styles.ctaPrimary : styles.ctaSecondary]}
          onPress={() => (typeof onDoor === 'function' ? onDoor(door.id) : onStart?.())}
          testID={DOOR_TEST_IDS[door.id]}
          accessibilityRole="button"
        >
          <Text style={door.primary ? styles.ctaPrimaryText : styles.ctaSecondaryText}>{t(door.labelKey)}</Text>
        </Pressable>
      ))}

      <Pressable
        style={[styles.cta, styles.ctaSecondary]}
        onPress={handleRestore}
        testID="first-run-restore"
        accessibilityRole="button"
      >
        <Text style={styles.ctaSecondaryText}>{t('circle.firstRun.restore')}</Text>
      </Pressable>

      {showRestoreNotice && (
        <View style={styles.notice} testID="first-run-restore-notice">
          <Text style={styles.noticeBody}>{t(FIRST_OPEN_WORDS.restoreHintKey)}</Text>
        </View>
      )}
    </ScrollView>
  );
}

function Bullet({ children }) {
  return (
    <View style={styles.bulletRow}>
      <Text style={styles.bulletDot}>•</Text>
      <Text style={styles.bulletText}>{children}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    padding:        theme.space.lg,
    backgroundColor: theme.color.paper,
    minHeight:      '100%',
    gap:            theme.space.md,
  },
  title: {
    fontFamily: theme.font.serif,
    fontSize:   28,
    color:      theme.color.ink,
    marginTop:  theme.space.xl,
  },
  lede: {
    fontFamily: theme.font.serifBody,
    fontSize:   16,
    lineHeight: 22,
    color:      theme.color.ink,
  },
  bullets: { marginVertical: theme.space.md, gap: theme.space.sm },
  bulletRow: { flexDirection: 'row', gap: theme.space.sm },
  bulletDot: { color: theme.color.accent, fontSize: 16, lineHeight: 22 },
  bulletText: {
    flex:       1,
    fontFamily: theme.font.serifBody,
    fontSize:   15,
    lineHeight: 22,
    color:      theme.color.ink,
  },
  cta: {
    paddingVertical:   theme.space.md,
    paddingHorizontal: theme.space.lg,
    borderRadius:      theme.radius.md,
    alignItems:        'center',
  },
  ctaPrimary:    { backgroundColor: theme.color.accent },
  ctaPrimaryText: { color: theme.color.paper, fontFamily: theme.font.serif, fontSize: 17 },
  ctaSecondary:  { borderWidth: 1, borderColor: theme.color.line, marginTop: theme.space.sm },
  ctaSecondaryText: { color: theme.color.ink, fontFamily: theme.font.serif, fontSize: 16 },
  notice: {
    marginTop:    theme.space.md,
    padding:      theme.space.md,
    borderWidth:  1,
    borderColor:  theme.color.line,
    borderRadius: theme.radius.md,
    backgroundColor: '#f8f4e5',
  },
  noticeBody: {
    fontFamily: theme.font.serifBody,
    fontSize:   14,
    lineHeight: 20,
    color:      theme.color.ink,
  },
});
