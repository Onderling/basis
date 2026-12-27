/**
 * basis-mobile v2 — the person's own basics (RN; web: profileBasics.js): handle + display name, and the coarse
 * location. Painted at the top of the person's own editor (CircleMijScreen, the default persona), where Mij's "Edit"
 * door leads; Mij itself is the declared screen (name, readings, devices) and lists no section by hand. Loads
 * getMyProfile and dispatches the pinboard mutations through the injected `callSkill`.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { t } from '../../core/localisation.js';
import { useTheme } from './themeContext.js';
import { fieldAfterLoad } from '@onderling-app/basis';
import Btn from './Btn.js';
import { personaCardStyles } from './partStyles.js';
import ThemedTextInput from './ThemedTextInput.js';   // every text input's colours come from the theme (lint-themed-inputs)

export default function ProfileBasics({ callSkill }) {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const [profile, setProfile] = useState({});
  // The identity fields are editable only once the profile has ANSWERED: before that they are empty, and what
  // someone typed there was overwritten when the load landed a few seconds later (seen on a phone, 2026-10-08).
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [handle, setHandle] = useState('');
  const [display, setDisplay] = useState('');
  const drawnRef = useRef({ handle: '', displayName: '' });   // the values the last load put in the fields
  const [geoQuery, setGeoQuery] = useState('');
  const [geoResult, setGeoResult] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (typeof callSkill !== 'function') return;
    const prof = await callSkill('pinboard', 'getMyProfile', {}).catch(() => null);
    const entry = prof?.entry ?? {};
    setProfile(entry);
    // a load keeps what the person typed: a field still showing the last loaded value takes the new one, an edited one
    // stays (a name typed while the profile was loading was wiped, and Save then sent nothing)
    const drawn = drawnRef.current;
    setHandle((cur) => fieldAfterLoad({ current: cur, drawn: drawn.handle, loaded: entry.handle ?? '' }));
    setDisplay((cur) => fieldAfterLoad({ current: cur, drawn: drawn.displayName, loaded: entry.displayName ?? '' }));
    drawnRef.current = { handle: entry.handle ?? '', displayName: entry.displayName ?? '' };
    if (prof) setProfileLoaded(true);
  }, [callSkill]);

  useEffect(() => { load(); }, [load]);

  const saveIdentity = useCallback(async () => {
    setBusy(true);
    try {
      if (handle && handle !== profile.handle) await callSkill('pinboard', 'setMyHandle', { handle: handle.trim() });
      if (display !== (profile.displayName ?? '')) await callSkill('pinboard', 'setMyDisplayName', { displayName: display.trim() });
    } catch { /* surfaced on reload */ }
    setBusy(false); load();
  }, [handle, display, profile, callSkill, load]);
  const geocode = useCallback(async () => {
    const q = geoQuery.trim(); if (!q) return;
    try { const r = await callSkill('pinboard', 'geocode', { query: q }); setGeoResult(r?.error ? null : r); } catch { setGeoResult(null); }
  }, [geoQuery, callSkill]);
  const saveLocation = useCallback(async () => {
    if (!geoResult) return;
    try { await callSkill('pinboard', 'setMyLocation', { cell: geoResult.cell, label: geoResult.label, source: 'geocode' }); } catch { /* */ }
    setGeoResult(null); setGeoQuery(''); load();
  }, [geoResult, callSkill, load]);
  const clearLocation = useCallback(async () => { try { await callSkill('pinboard', 'clearMyLocation', {}); } catch { /* */ } load(); }, [callSkill, load]);

  return (
    <View style={styles.wrap} testID="profile-basics">
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>{t('circle.profile.identity')}</Text>
        <Field styles={styles} label={t('circle.profile.handle')} value={handle} onChangeText={setHandle} editable={profileLoaded} testID="profile-handle" />
        <Field styles={styles} label={t('circle.profile.displayName')} value={display} onChangeText={setDisplay} editable={profileLoaded} testID="profile-display" />
        {/* Save is the one primary act here; Search is quiet, "Use this" on a found place its primary, Clear a text button */}
        <Btn variant="primary" label={t('circle.profile.save')} onPress={saveIdentity} disabled={!profileLoaded || busy} style={styles.start} testID="profile-save" />
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>{t('circle.profile.location')}</Text>
        <Text style={styles.locCurrent}>{profile.location?.label ? t('circle.profile.loc_current', { label: profile.location.label }) : t('circle.profile.loc_none')}</Text>
        <View style={styles.row}>
          <ThemedTextInput style={styles.input} value={geoQuery} onChangeText={setGeoQuery} placeholder={t('circle.profile.geo_placeholder')} placeholderTextColor={theme.color.inkSoft} testID="profile-geo" />
          <Btn variant="quiet" label={t('circle.profile.geo_search')} onPress={geocode} testID="profile-geo-search" />
        </View>
        {geoResult?.label && (
          <View style={styles.row}>
            <Text style={styles.locResult}>{geoResult.label}</Text>
            <Btn variant="primary" label={t('circle.profile.geo_use')} onPress={saveLocation} testID="profile-geo-use" />
          </View>
        )}
        {profile.location?.label && <Btn variant="ghost" label={t('circle.profile.loc_clear')} onPress={clearLocation} style={styles.start} testID="profile-loc-clear" />}
        {/* WHO sees the location is a disclosure per circle — further down in this same editor */}
        <Text style={styles.muted} testID="profile-loc-disclosure">{t('circle.profile.loc_disclosure_hint')}</Text>
      </View>
      {busy && <Text style={styles.muted}>{t('circle.profile.saving')}</Text>}
    </View>
  );
}

function Field({ styles, label, value, onChangeText, editable = true, testID }) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <ThemedTextInput style={[styles.input, !editable && styles.inputWaiting]} value={value} onChangeText={onChangeText} editable={editable} autoCapitalize="none" testID={testID} />
    </View>
  );
}

// the same cards as the rest of "Name and personas" (PERSONA_CARD_LOOK through personaCardStyles); the theme's tokens only
const makeStyles = (theme) => {
  const c = theme.color, sp = theme.space, ty = theme.type, w = theme.weight;
  const card = personaCardStyles(theme);
  return StyleSheet.create({
    wrap: { gap: sp.lg, marginBottom: sp.lg },
    section: { ...card.panel, gap: sp.md },
    sectionTitle: { fontSize: ty.meta, fontWeight: w.bold, textTransform: 'uppercase', color: c.inkSoft },
    field: { gap: sp.xs },
    fieldLabel: card.key,
    input: { ...card.input, flex: 1 },
    inputWaiting: { opacity: 0.5 },
    row: { flexDirection: 'row', gap: sp.sm, alignItems: 'center' },
    start: { alignSelf: 'flex-start' },
    muted: { fontSize: ty.small, color: c.inkSoft },
    locCurrent: { fontSize: ty.body, color: c.ink },
    locResult: { flex: 1, fontSize: ty.body, color: c.ink },
  });
};
