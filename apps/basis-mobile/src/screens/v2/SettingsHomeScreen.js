/**
 * basis-mobile v2 — the person's settings behind the settings button (the gear beside the persona button, on every
 * tab) (RN; web: circleSettingsHome.js): the home paints the declared bands, each under its label (This app · This
 * device and your account · Help, and Developer only with the switch on), each row a door; the chooser lists the
 * person's circles, each opening that circle's settings screen. What is listed, in which band and order, is the
 * manifest's (`settingsHomeBands`); this only paints, with the shared parts (SectionLabel, OpenRow). "Find a setting"
 * stands at the top: while something is typed its results (the shared `settingsSearch`) stand in place of the bands.
 */
import React, { useMemo, useState } from 'react';
import { View, Text, Pressable, ScrollView, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { t } from '../../core/localisation.js';
import { settingsHomeBands } from '../../../../basis/src/v2/settingsHome.js';
import { settingsSearch } from '../../../../basis/src/v2/settingsSearch.js';
import { basisManifest } from '../../../../basis/src/index.js';
import { useTheme } from './themeContext.js';
import { FAB_CLEARANCE } from './fab.js';
import { versionLine } from '../../../../basis/src/v2/versionLine.js';
import Constants from 'expo-constants';
import { SectionLabel, OpenRow, SettingsSearchField } from './Parts.js';

// each row's testID, by what it opens: a group's screen, the chooser, the developer tool, a door (web: ROW_CLASS)
const ROW_TEST_ID = {
  group: (r) => `settings-group-${r.id}`,
  'per-circle': () => 'settings-per-circle',
  advanced: () => 'settings-advanced',
  door: (r) => `settings-door-${r.id}`,
};

export default function SettingsHomeScreen({ onBack, backLabel = null, onOpenGroup, onOpenPerCircle, onOpenDoor, onAdvanced }) {
  const styles = useStyles();
  // what each kind of row does here; a row whose act the host did not give is not painted (Advanced: the developer switch)
  const act = {
    group: typeof onOpenGroup === 'function' ? (r) => onOpenGroup(r.id) : null,
    'per-circle': typeof onOpenPerCircle === 'function' ? () => onOpenPerCircle() : null,
    advanced: typeof onAdvanced === 'function' ? () => onAdvanced() : null,
    door: typeof onOpenDoor === 'function' ? (r) => onOpenDoor({ id: r.id, labelKey: r.labelKey, target: r.target }) : null,
  };
  const bands = settingsHomeBands(basisManifest, act);
  // "Find a setting": what the home shows, searched (web parity); a section's result opens its group's screen at that row
  const [query, setQuery] = useState('');
  const found = settingsSearch(basisManifest, query, { t, acts: act });
  return (
    <Page title={t('circle.settings_home.title')} onBack={onBack} backLabel={backLabel} testID="settings-home">
      <SettingsSearchField value={query} onChange={setQuery} placeholder={t('circle.settings_search.field')} results={found}
        noneText={t('circle.settings_search.none')} labelOf={t}
        onChoose={(r) => (r.sectionId ? onOpenGroup(r.groupId, { focus: r.sectionId }) : act[r.opens](r.row))} />
      {found === null && bands.map((b) => (
        <View key={b.id} testID={`settings-band-${b.id}`}>
          <SectionLabel>{t(b.labelKey)}</SectionLabel>
          {b.rows.map((r) => <OpenRow key={r.id} label={t(r.labelKey)} onOpen={() => act[r.opens](r)} testID={ROW_TEST_ID[r.opens](r)} />)}
        </View>
      ))}
      {/* the version this build was made from (its tree's exact clean tag, through the build; none → dev) — web's line */}
      <Text style={styles.fact} testID="settings-version">{versionLine(Constants.expoConfig?.extra?.appVersion ?? null, t)}</Text>
    </Page>
  );
}

/** "Per kring": the person's circles, each a door to that circle's own settings (never a copy of them). */
export function CircleSettingsChooserScreen({ circles = [], onBack, onOpenCircle }) {
  const styles = useStyles();
  return (
    <Page title={t('circle.settings_home.per_circle')} onBack={onBack} testID="settings-circles">
      {circles.length === 0 ? <Text style={styles.fact}>{t('circle.settings_home.no_circles')}</Text> : null}
      {circles.map((c) => <OpenRow key={c.id} label={c.name || c.id} onOpen={() => onOpenCircle?.(c)} testID={`settings-circle-${c.id}`} />)}
    </Page>
  );
}

function Page({ title, onBack, backLabel = null, testID, children }) {
  const styles = useStyles();
  return (
    <ScrollView style={styles.wrap} contentContainerStyle={styles.content} testID={testID}>
      <View style={styles.header}>
        {typeof onBack === 'function' && <Pressable onPress={onBack} testID="settings-back"><Text style={styles.back}>{backLabel ?? t('circle.settings_home.back')}</Text></Pressable>}
        <Text style={styles.title}>{title}</Text>
      </View>
      {children}
    </ScrollView>
  );
}

function useStyles() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return useMemo(() => StyleSheet.create({
    wrap: { flex: 1, backgroundColor: theme.color.paper },
    content: { padding: 16, paddingTop: 16 + (insets?.top ?? 0), paddingBottom: FAB_CLEARANCE },
    header: { marginBottom: 12, gap: 6 },
    back: { fontSize: 14, color: theme.color.inkSoft },
    title: { fontFamily: theme.font.serif, fontSize: 22, fontWeight: '600', color: theme.color.ink },
    fact: { fontSize: 14, color: theme.color.inkSoft },
  }), [theme, insets]);
}
