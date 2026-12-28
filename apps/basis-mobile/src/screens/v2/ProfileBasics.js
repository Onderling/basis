/**
 * basis-mobile v2 — the person's own basics (RN; web: profileBasics.js): "Your name" (one field: what is typed is what
 * members see, as typed; the shared `saveYourName` writes it), and the coarse location, with how coarsely a circle may see
 * it (`coarsenessLine` over the shared view model's `general.place`, handed in as `place`). Painted at the top of the person's own editor (CircleMijScreen, the default persona), where Mij's "Edit"
 * door leads; Mij itself is the declared screen (name, readings, devices) and lists no section by hand. Loads
 * getMyProfile and dispatches the pinboard mutations through the injected `callSkill`.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { t } from '../../core/localisation.js';
import { useTheme } from './themeContext.js';
import { fieldAfterLoad, yourNameOf, saveYourName, coarsenessLine } from '@onderling-app/basis';
import Btn from './Btn.js';
import { personaCardStyles } from './partStyles.js';
import ThemedTextInput from './ThemedTextInput.js';   // every text input's colours come from the theme (lint-themed-inputs)

export default function ProfileBasics({ callSkill, place = null }) {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const [profile, setProfile] = useState({});
  // The identity fields are editable only once the profile has ANSWERED: before that they are empty, and what
  // someone typed there was overwritten when the load landed a few seconds later (seen on a phone, 2026-10-08).
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [name, setName] = useState('');
  const [nameError, setNameError] = useState(null);   // a locale key: why the last name save did not go
  const drawnRef = useRef('');   // the name the last load put in the field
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
    const loaded = yourNameOf(entry);
    setName((cur) => fieldAfterLoad({ current: cur, drawn, loaded }));
    drawnRef.current = loaded;
    if (prof) setProfileLoaded(true);
  }, [callSkill]);

  useEffect(() => { load(); }, [load]);

  // "Your name": one field, both facts as typed, no uniqueness question (the shared saveYourName)
  const saveName = useCallback(async () => {
    setBusy(true); setNameError(null);
    const r = await saveYourName(name, { callSkill, profile });
    setNameError(r.ok ? null : r.error);
    setBusy(false); load();
  }, [name, profile, callSkill, load]);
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
        <Text style={styles.sectionTitle}>{t('circle.profile.your_name')}</Text>
        {/* the name keeps its own Save beside it: the only fact here saved by a button */}
        <View style={styles.row}>
          <ThemedTextInput style={[styles.input, !profileLoaded && styles.inputWaiting]} value={name} onChangeText={setName}
            editable={profileLoaded} accessibilityLabel={t('circle.profile.your_name')} testID="profile-name" />
          <Btn variant="primary" label={t('circle.profile.save')} onPress={saveName} disabled={!profileLoaded || busy} testID="profile-save" />
        </View>
        <Text style={[styles.muted, nameError && styles.error]} testID="profile-name-hint">{t(nameError ?? 'circle.profile.your_name_hint')}</Text>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>{t('circle.profile.location')}</Text>
        <Text style={styles.locCurrent}>{profile.location?.label ? t('circle.profile.loc_current', { label: profile.location.label }) : t('circle.profile.loc_none')}</Text>
        {/* how coarsely a circle may see the place, in words: it has no row of its own under "About you" to say it */}
        {coarsenessLine(place?.ladder, t) ? <Text style={styles.muted} testID="profile-loc-coarseness">{coarsenessLine(place?.ladder, t)}</Text> : null}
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

// the same cards as the rest of "Name and personas" (PERSONA_CARD_LOOK through personaCardStyles); the theme's tokens only
const makeStyles = (theme) => {
  const c = theme.color, sp = theme.space, ty = theme.type, w = theme.weight;
  const card = personaCardStyles(theme);
  return StyleSheet.create({
    wrap: { gap: sp.lg, marginBottom: sp.lg },
    section: { ...card.panel, gap: sp.md },
    sectionTitle: { fontSize: ty.meta, fontWeight: w.bold, textTransform: 'uppercase', color: c.inkSoft },
    input: { ...card.input, flex: 1 },
    inputWaiting: { opacity: 0.5 },
    row: { flexDirection: 'row', gap: sp.sm, alignItems: 'center' },
    start: { alignSelf: 'flex-start' },
    muted: { fontSize: ty.small, color: c.inkSoft },
    error: { color: c.danger },
    locCurrent: { fontSize: ty.body, color: c.ink },
    locResult: { flex: 1, fontSize: ty.body, color: c.ink },
  });
};
