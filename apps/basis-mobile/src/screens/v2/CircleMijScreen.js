/**
 * basis-mobile v2 — "Mij → persona's" (RN, bulletin design language).
 *
 * RN mirror of web's circleMij.js over the SHARED read-model
 * (apps/basis/src/v2/personaView.js → buildMijViewModel; web ≡ mobile by
 * construction). Three stacked sections:
 *   1. MIJN ALGEMENE PERSONA — the default profile's properties as rows
 *      (mono key · value · ladder hint) + offerings/drivers as chips with a
 *      dashed "+ vaardigheid of drijfveer" inline form,
 *   2. PERSONA'S — one card per profile; the root card is the truth layer
 *      (rust border); other cards show per key: volgt-algemeen / EIGEN / ∅,
 *   3. PER CIRCLE — who sees what, as stacked cards per circle (a table is
 *      cramped on mobile — listed web/mobile idiom difference): persona ·
 *      key · niveau · released value · charter line, with the share/withdraw
 *      actions and the dashed share-affordance.
 *
 * Thin shell: ALL model logic lives in the shared read-model; ALL op wiring
 * (the listAgents → getProfileProperties/getProfileDisclosure →
 * getPersonaRelease → buildMijViewModel sequence + the edit ops) lives in the
 * portable host module src/core/mijHost.js (tested in test/mijHost.test.js).
 * This file renders + re-loads after each edit (persisted state, not the tap).
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, Pressable, ScrollView, StyleSheet, Image } from 'react-native';
import { t, lang } from '../../core/localisation.js';
import { useTheme } from './themeContext.js';
import ProfileBasics from './ProfileBasics.js';
import Btn from './Btn.js';
import { driverSections, interestTagsAfter, saveDriver, removeDriver } from '../../../../basis/src/v2/driversSection.js';
import { labelChips, toggleLabel } from '../../../../basis/src/v2/labelProposal.js';
import { setMatchMode } from '../../../../basis/src/v2/matchSteering.js';   // "use for matching": off · quiet · notify
import { MATCH_MODES } from '@onderling/agent-registry';
import { personaPanelState } from '../../../../basis/src/v2/personaView.js';   // loading · unavailable · the panel (web parity)
import { setMayAsk } from '../../../../basis/src/v2/offeringAskList.js';   // "people may ask me" about a shown offering
import { matchDeclines } from '../../core/matchDeclinesStore.js';   // the labels stopped with "not for me" (this phone)   // the chips under the text: proposed labels, on until tapped
import { shareOutcome, SHARING_NOW, mediaRefusedHere } from '../../../../basis/src/v2/shareOutcome.js';
import { sentUnaskedLine } from '../../../../basis/src/v2/sentUnaskedRow.js';
import {
  loadMijModel, setGeneralProperty, createPersona,
  toggleDisclosure, shareDisclosureToCircle,
  setProfilePicture, loadCurrentPicture, resolveSealedThumbUri,
} from '../../core/mijHost.js';
import ThemedTextInput from './ThemedTextInput.js';   // every text input's colours come from the theme (lint-themed-inputs)

/* Mobile t() falls back to the FULL key on a miss (no defaultValue param like
 * web's t) — resolve with an explicit fallback so raw driver keys render as
 * themselves, exactly like web's { defaultValue } does. */
const trOr = (key, fallback, params) => {
  const v = t(key, params);
  return v === key ? fallback : v;
};
const keyLabel = (key) => trOr(`circle.aboutme.key.${key}`, key);
const rungLabel = (rung) => trOr(`circle.mij.rung.${rung}`, rung);

/** Localised finest→coarsest ladder hint, e.g. "ladder: wijk → gemeente → regio → ∅". */
const ladderHint = (ladder) => (Array.isArray(ladder) && ladder.length
  ? t('circle.mij.ladder_hint', { ladder: ladder.map(rungLabel).join(' → ') })
  : '');

/** Bulletin section chrome: rust mono eyebrow + italic tagline over a 3px ink top-rule. */
function Section({ eyebrowKey, taglineKey, children }) {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  return (
    <View style={styles.section}>
      <View style={styles.sectionHead}>
        <Text style={styles.eyebrow}>{t(eyebrowKey)}</Text>
        <Text style={styles.tagline}>{t(taglineKey)}</Text>
      </View>
      {children}
    </View>
  );
}

export default function CircleMijScreen({ callSkill, emitMemberProps, lastShared = null, resealMediaForCircle = null, profilePicture = null, personaId, circles = [], canCarryMedia = null }) {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const [model, setModel] = useState(null);
  const [stoppedLabels, setStoppedLabels] = useState([]);   // labels the person stopped matching on, this phone
  const [picUri, setPicUri] = useState(null);             // current profile picture as a data: URI (or null)
  const [openEditor, setOpenEditor] = useState(null);     // property key whose inline editor is open
  const [propDrafts, setPropDrafts] = useState({});       // free-text property edits before save
  const [driverForm, setDriverForm] = useState(null);           // {section, text, tags, off} | null — a section's add form (`off` = the proposed labels tapped away)
  const [interestDraft, setInterestDraft] = useState('');        // the interest being typed (one tag)
  const [personaForm, setPersonaForm] = useState(null);   // {name} | null — the dashed new-persona form
  const [addShareFor, setAddShareFor] = useState(null);   // circleId whose share-affordance is open
  const [shareState, setShareState] = useState({});       // `${circleId}:${personaId}` → 'sharing' | the share's result

  const load = useCallback(async () => {
    // a load that throws is a failed one (`ok: false`), never a panel left on "Loading…"
    const m = await loadMijModel({ callSkill, personaId, circles }).catch(() => ({ ok: false }));
    setModel(m);
    setStoppedLabels((await matchDeclines.read()).labels);
    // Resolve the general persona's current picture to a preview URI (owner self-opener).
    if (profilePicture) {
      const [ref, opener] = await Promise.all([
        loadCurrentPicture({ callSkill, defaultId: m?.defaultId }),
        profilePicture.getOpener?.() ?? null,
      ]);
      setPicUri(ref && opener ? resolveSealedThumbUri(ref, opener) : null);
    }
  }, [callSkill, personaId, circles, profilePicture]);

  useEffect(() => { load(); }, [load]);

  // Section-1 profile picture — open the picker, seal to the OWNER's gateway, record it
  // on the general persona (host helper), then re-read so the preview reflects state.
  const onSetPicture = useCallback(async () => {
    if (!profilePicture) return;
    const mediaGateway = await profilePicture.getGateway?.();
    if (!mediaGateway) return;                             // sealed-only / no identity → row stays inert
    await setProfilePicture({
      callSkill, defaultId: model?.defaultId, mediaGateway,
      openFilePicker: profilePicture.openFilePicker, encodeImage: profilePicture.encodeImage,
      localActor: profilePicture.localActor, t,
    });
    await load();
  }, [callSkill, model?.defaultId, profilePicture, load]);

  // ── the op callbacks — the same sequence the web host fires, then re-read ──
  const onSetProperty = useCallback(async (key, value) => {
    await setGeneralProperty({ callSkill, defaultId: model?.defaultId, key, value });
    setOpenEditor(null);
    await load();
  }, [callSkill, model?.defaultId, load]);

  // the drivers (offerings · interests · goals) on the general persona, through the one shared write path (web parity)
  const onSaveDriver = useCallback(async (section, input) => {
    await saveDriver({ callSkill, personaId: model?.defaultId ?? 'default', section, input });
    setDriverForm(null);
    setInterestDraft('');
    await load();
  }, [callSkill, model?.defaultId, load]);
  const onRemoveDriver = useCallback(async (key) => {
    await removeDriver({ callSkill, personaId: model?.defaultId ?? 'default', key });
    await load();
  }, [callSkill, model?.defaultId, load]);

  const onCreatePersona = useCallback(async () => {
    const name = (personaForm?.name ?? '').trim();
    if (!name) return;
    await createPersona({ callSkill, name, takeOfferings: personaForm?.takeOfferings === true });
    setPersonaForm(null);
    await load();
  }, [callSkill, personaForm, load]);

  const onToggleDisclosure = useCallback(async (contextId, key, enabled, forPersonaId) => {
    await toggleDisclosure({ callSkill, personaId: forPersonaId, defaultId: model?.defaultId, contextId, key, enabled });
    setAddShareFor(null);
    await load();
  }, [callSkill, model?.defaultId, load]);

  // "use for matching" for one driver in one circle (the shared setMatchMode), then a fresh read
  const onSetMatchMode = useCallback(async (circleId, key, mode, forPersonaId) => {
    await setMatchMode({ callSkill, personaId: forPersonaId ?? (model?.defaultId ?? 'default'), circleId, key, mode });
    await load();
  }, [callSkill, model?.defaultId, load]);

  // "people may ask me" about an offering this circle sees (the shared setMayAsk), then a fresh read
  const onSetMayAsk = useCallback(async (circleId, key, on, forPersonaId) => {
    await setMayAsk({ callSkill, personaId: forPersonaId ?? (model?.defaultId ?? 'default'), circleId, key, on });
    await load();
  }, [callSkill, model?.defaultId, load]);

  const onResumeLabel = useCallback(async (label) => { await matchDeclines.resumeLabel(label); await load(); }, [load]);

  // personas#2 — push a persona's current disclosure for the circle up to its roster.
  const onShareToCircle = useCallback(async (circleId, forPersonaId, { stop = false } = {}) => {
    const k = stop ? `${circleId}:stop` : `${circleId}:${forPersonaId}`;
    setShareState((s) => ({ ...s, [k]: 'sharing' }));
    let res;
    try { res = await shareDisclosureToCircle({ callSkill, emitMemberProps, lastShared, resealMediaForCircle, circleId, personaId: forPersonaId }); }
    catch (err) { res = { ok: false, reason: err?.message ?? String(err) }; }
    setShareState((s) => ({ ...s, [k]: res ?? { ok: false, reason: 'failed' } }));
  }, [callSkill, emitMemberProps, lastShared, resealMediaForCircle]);
  /** What a share says it did — the one shared sentence (web parity: shareOutcome). */
  const saidFor = (state, stopping = false) => {
    if (state === 'sharing') return t(SHARING_NOW.key);
    const o = shareOutcome(state, { stopping });
    return t(o.key, o.params);
  };

  // A whenField property (availability) can carry an optional free-text "when" note (the
  // descriptor's finest 'detail' rung). Compose { state, when } when a when is present; a bare
  // state string otherwise — mirrors web's circleMij compose().
  const composeWhen = (p, state) => {
    const w = String(propDrafts[`${p.key}__when`] ?? p.when ?? '').trim();
    return (p.whenField && w) ? { state, when: w } : state;
  };

  // no model yet = the first load still runs; a model that is not ok = the load failed (the shared decision)
  const panel = personaPanelState(model);
  if (panel.show !== 'panel') {
    return <Text style={styles.empty}>{t(panel.key)}</Text>;
  }

  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.root} testID="mij-scroll">
      {/* the person's own basics on top (handle, name, location) — Mij's "Edit" leads here (web: profileBasics.js) */}
      {personaId === 'default' || personaId === model.defaultId ? <ProfileBasics callSkill={callSkill} /> : null}
      {/* ── 1 · MIJN ALGEMENE PERSONA — de waarheidslaag ─────────────────── */}
      <Section eyebrowKey="circle.mij.general_eyebrow" taglineKey="circle.mij.general_tagline">
        <View style={styles.panel}>
          {/* profile picture (media attribute) — sealed to the owner's own key; the
              per-circle re-seal happens later on disclosure (option (a)). */}
          {profilePicture ? (
            <View style={styles.picRow} testID="mij-profile-picture">
              <Text style={styles.key}>{t('circle.mij.profilePicture')}</Text>
              <Pressable style={styles.picBtn} accessibilityRole="button" onPress={onSetPicture}>
                {picUri ? (
                  <Image source={{ uri: picUri }} style={styles.picPreview} accessibilityLabel={t('circle.mij.profilePicture')} />
                ) : (
                  <View style={[styles.picPreview, styles.picPlaceholder]}>
                    <Text style={styles.picPlaceholderText}>{t('circle.mij.picture_add')}</Text>
                  </View>
                )}
              </Pressable>
            </View>
          ) : null}
          {(model.general?.properties || []).map((p) => {
            // A property may carry an `l10n` prefix (e.g. availability) so its
            // value + bucket options localise; charter attributes show raw values.
            const valLabel = (v) => (p.l10n && v != null ? trOr(`${p.l10n}.${v}`, v) : v);
            return (
            <View key={p.key} style={styles.propRow} testID={`mij-prop-${p.key}`}>
              <View style={styles.propLine}>
                <Text style={styles.key}>{keyLabel(p.key)}</Text>
                <Pressable
                  accessibilityRole="button"
                  style={styles.valueBtn}
                  onPress={() => setOpenEditor((k) => (k === p.key ? null : p.key))}
                >
                  <Text style={[styles.value, p.value == null && styles.valueUnset]}>
                    {valLabel(p.value) ?? t('circle.mij.not_set')}
                  </Text>
                </Pressable>
                <Text style={styles.ladder}>{ladderHint(p.ladder)}</Text>
              </View>
              {openEditor === p.key ? (
                <View style={styles.editorRow}>
                  {p.free ? (
                    <>
                      <ThemedTextInput
                        style={styles.input}
                        defaultValue={p.value ?? ''}
                        placeholder={t('circle.aboutme.place_placeholder')}
                        placeholderTextColor={theme.color.inkSoft}
                        onChangeText={(v) => setPropDrafts((d) => ({ ...d, [p.key]: v }))}
                      />
                      <Pressable
                        style={styles.btnPrimary}
                        accessibilityRole="button"
                        onPress={() => onSetProperty(p.key, String(propDrafts[p.key] ?? p.value ?? '').trim())}
                      >
                        <Text style={styles.btnPrimaryText}>{t('circle.aboutme.save')}</Text>
                      </Pressable>
                    </>
                  ) : (
                    <>
                      {(p.buckets || []).map((b) => {
                        const active = b === p.value;
                        return (
                          <Pressable
                            key={b}
                            style={[styles.bucket, active && styles.bucketActive]}
                            accessibilityRole="button"
                            accessibilityState={{ selected: active }}
                            onPress={() => onSetProperty(p.key, composeWhen(p, b))}
                          >
                            <Text style={[styles.bucketText, active && styles.bucketTextActive]}>{valLabel(b)}</Text>
                          </Pressable>
                        );
                      })}
                      {p.whenField ? (
                        <>
                          <ThemedTextInput
                            style={styles.input}
                            defaultValue={p.when ?? ''}
                            placeholder={t('circle.mij.availability_when_ph')}
                            placeholderTextColor={theme.color.inkSoft}
                            onChangeText={(v) => setPropDrafts((d) => ({ ...d, [`${p.key}__when`]: v }))}
                          />
                          <Pressable
                            style={styles.btnPrimary}
                            accessibilityRole="button"
                            onPress={() => onSetProperty(p.key, composeWhen(p, p.value ?? p.buckets[0]))}
                          >
                            <Text style={styles.btnPrimaryText}>{t('circle.aboutme.save')}</Text>
                          </Pressable>
                        </>
                      ) : null}
                    </>
                  )}
                </View>
              ) : null}
            </View>
            );
          })}

          {/* the drivers in three sections (shared `driverSections`): offerings · interests · goals — each chip can be
              taken off; release per circle is the Circles section, by key (web parity: circleMij.js) */}
          {driverSections(model.general?.drivers || []).map((ds) => (
            <View key={ds.id} style={styles.propRow} testID={`mij-drivers-${ds.id}`}>
              <View style={styles.propLine}>
                <Text style={styles.key}>{t(ds.labelKey)}</Text>
                <Text style={styles.ladder}>{ladderHint(['all', 'none'])}</Text>
              </View>
              <View style={styles.chips}>
                {ds.id === 'interests'
                  ? ds.tags.map((tg) => (
                    <View key={tg} style={styles.chip} testID={`mij-interest-${tg}`}>
                      <Text style={styles.chipText}>{tg}</Text>
                      <Pressable accessibilityRole="button" accessibilityLabel={t('circle.mij.driver_remove', { what: tg })}
                        onPress={() => onSaveDriver('interests', { tags: interestTagsAfter(ds.tags, { remove: tg }) })} testID={`mij-interest-remove-${tg}`}>
                        <Text style={styles.chipTag}>×</Text>
                      </Pressable>
                    </View>
                  ))
                  : ds.rows.map((d) => {
                    // the coarse rung an offering coarsens to under disclosure: its taxonomy category
                    const coarse = d.categoryId ? ((d.categoryLabel && (d.categoryLabel[lang()] || d.categoryLabel.nl)) || d.categoryId) : null;
                    return (
                      <View key={d.key} style={styles.chip} testID={`mij-chip-${d.key}`}>
                        <Text style={styles.chipText}>{d.text || d.tags.join(', ')}</Text>
                        {d.tags.map((tg) => <Text key={tg} style={styles.chipTag}>{tg}</Text>)}
                        {coarse ? <Text style={styles.chipBadge}>{t('circle.mij.approx', { category: coarse })}</Text> : null}
                        <Pressable accessibilityRole="button" accessibilityLabel={t('circle.mij.driver_remove', { what: d.text || d.key })}
                          onPress={() => onRemoveDriver(d.key)} testID={`mij-chip-remove-${d.key}`}>
                          <Text style={styles.chipTag}>×</Text>
                        </Pressable>
                      </View>
                    );
                  })}
              </View>
              {ds.id === 'interests' ? (
                <View style={styles.form}>
                  <ThemedTextInput style={styles.input} value={interestDraft} placeholder={t('circle.mij.interest_add_ph')}
                    placeholderTextColor={theme.color.inkSoft} onChangeText={setInterestDraft} testID="mij-interest-input" />
                  <Btn variant="primary" label={t('circle.mij.offering_save')} testID="mij-interest-add"
                    onPress={() => { if (interestDraft.trim()) onSaveDriver('interests', { tags: interestTagsAfter(ds.tags, { add: interestDraft }) }); }} />
                </View>
              ) : driverForm?.section === ds.id ? (
                <View style={styles.form}>
                  <ThemedTextInput style={styles.input} value={driverForm.text}
                    placeholder={t(ds.id === 'goals' ? 'circle.mij.goal_text_ph' : 'circle.mij.offering_text_ph')}
                    placeholderTextColor={theme.color.inkSoft} onChangeText={(v) => setDriverForm((f) => ({ ...f, text: v }))} />
                  <ThemedTextInput style={styles.input} value={driverForm.tags} placeholder={t('circle.mij.offering_tags_ph')}
                    placeholderTextColor={theme.color.inkSoft} onChangeText={(v) => setDriverForm((f) => ({ ...f, tags: v }))} />
                  {(() => {
                    // the proposed labels as chips (the shared `labelChips`): on until tapped; what is left on is saved
                    const { chips, costKey } = labelChips({ text: driverForm.text, kind: ds.kind, off: driverForm.off });
                    if (!chips.length && !costKey) return null;
                    return (
                      <View style={styles.labels} testID={`mij-labels-${ds.id}`}>
                        {chips.length ? <Text style={styles.labelsNote}>{t('circle.labels.title')}</Text> : null}
                        {chips.map((c) => (
                          <Pressable key={c.label} style={[styles.label, !c.on && styles.labelOff]} accessibilityRole="button"
                            accessibilityState={{ selected: c.on }}
                            accessibilityLabel={t(c.on ? 'circle.labels.chip_on' : 'circle.labels.chip_off', { label: c.label })}
                            onPress={() => setDriverForm((f) => ({ ...f, off: toggleLabel(f.off, c.label) }))} testID={`mij-label-${c.label}`}>
                            <Text style={[styles.labelText, !c.on && styles.labelTextOff]}>{c.label}</Text>
                          </Pressable>
                        ))}
                        {costKey ? <Text style={styles.labelsNote}>{t(costKey)}</Text> : null}
                      </View>
                    );
                  })()}
                  <View style={styles.formActions}>
                    <Pressable style={styles.btnPrimary} accessibilityRole="button"
                      onPress={() => {
                        if (!driverForm.text.trim() && !driverForm.tags.trim()) return;
                        const { labels, categoryId } = labelChips({ text: driverForm.text, kind: ds.kind, off: driverForm.off });
                        onSaveDriver(ds.id, { text: driverForm.text.trim(), tags: driverForm.tags.trim(), labels, categoryId });
                      }}>
                      <Text style={styles.btnPrimaryText}>{t('circle.mij.offering_save')}</Text>
                    </Pressable>
                    <Pressable style={styles.btnGhost} accessibilityRole="button" onPress={() => setDriverForm(null)}>
                      <Text style={styles.btnGhostText}>{t('circle.mij.offering_cancel')}</Text>
                    </Pressable>
                  </View>
                </View>
              ) : (
                <Pressable style={styles.addDashed} accessibilityRole="button" testID={`mij-add-${ds.id}`}
                  onPress={() => setDriverForm({ section: ds.id, text: '', tags: '', off: [] })}>
                  <Text style={styles.addDashedText}>{t(ds.id === 'goals' ? 'circle.mij.goal_add' : 'circle.mij.offering_add')}</Text>
                </Pressable>
              )}
            </View>
          ))}
        </View>
      </Section>

      {/* ── 2 · PERSONA'S — filters + uitzonderingen op de algemene ───────── */}
      <Section eyebrowKey="circle.mij.personas_eyebrow" taglineKey="circle.mij.personas_tagline">
        {(model.personas || []).map((p) => (
          <View key={p.id} style={[styles.card, p.isDefault && styles.cardRoot]} testID={`mij-persona-${p.id}`}>
            <View style={styles.cardHead}>
              <Text style={styles.cardName}>{p.name}</Text>
              {p.isDefault ? <Text style={styles.cardTag}>{t('circle.mij.truth_tag')}</Text> : null}
            </View>
            {(p.entries || []).map((entry) => (
              <View key={entry.key} style={styles.entry}>
                <Text style={styles.entryKey}>{keyLabel(entry.key)}</Text>
                {entry.state === 'own' ? (
                  <View style={styles.entryOwn}>
                    {/* the root card's own values ARE the general truth — no EIGEN mark there */}
                    {!p.isDefault ? <Text style={styles.ownMark}>{t('circle.mij.own_mark')}</Text> : null}
                    {/* value-localised keys (availability) show their localised token, not a raw one */}
                    <Text style={styles.ownValue}>
                      {(entry.l10n && entry.value != null ? trOr(`${entry.l10n}.${entry.value}`, entry.value) : entry.value) ?? ''}
                    </Text>
                  </View>
                ) : entry.state === 'inherit' ? (
                  <Text style={styles.inherit}>{t('circle.mij.follows_general')}</Text>
                ) : (
                  <Text style={styles.absent}>{t('circle.mij.absent')}</Text>
                )}
              </View>
            ))}
            {/* who may write to this persona first (firstContact.js, web twin: circleMij's card): each control's choices,
                the one in force marked; a tap sets it on THIS persona through the waist, then the model is read again */}
            {(p.firstContact || []).map((row) => (
              <View key={row.key} style={styles.firstContact}>
                <Text style={styles.entryKey}>{t(row.labelKey)}</Text>
                {row.choices.map((choice) => {
                  const on = choice.value === row.value;
                  return (
                    <Pressable key={String(choice.value)} accessibilityRole="button" accessibilityState={{ selected: on }} disabled={on}
                      style={[styles.choice, on && styles.choiceOn]}
                      testID={`mij-first-contact-${p.id}-${row.key}-${String(choice.value)}`}
                      onPress={async () => { try { await callSkill('agents', 'setProfileProperty', { id: p.id, key: row.key, value: choice.value }); } catch { /* the model shows what holds */ } await load(); }}>
                      <Text style={[styles.choiceText, on && styles.choiceTextOn]}>{t(choice.labelKey)}</Text>
                    </Pressable>
                  );
                })}
              </View>
            ))}
            {/* how far the person's own "+" goes for this persona (plusCeilingRow.js, web twin: circleMij's card): its four
                choices, the one in force marked; a tap writes what the row says (its own op) for THIS persona */}
            {p.plusCeiling ? ((row) => (
              <View style={styles.firstContact}>
                <Text style={styles.entryKey}>{t(row.labelKey)}</Text>
                {row.choices.map((choice) => {
                  const on = choice.value === row.value;
                  return (
                    <Pressable key={String(choice.value)} accessibilityRole="button" accessibilityState={{ selected: on }} disabled={on}
                      style={[styles.choice, on && styles.choiceOn]}
                      testID={`mij-plus-ceiling-${p.id}-${choice.value}`}
                      onPress={async () => { try { const w = row.write(choice.value); await callSkill(w.app, w.opId, w.args); } catch { /* the model shows what holds */ } await load(); }}>
                      <Text style={[styles.choiceText, on && styles.choiceTextOn]}>{t(choice.labelKey)}</Text>
                    </Pressable>
                  );
                })}
                <Text style={styles.inherit}>{t(row.hintKey)}</Text>
              </View>
            ))(p.plusCeiling) : null}
            {/* what goes out without asking (sentUnaskedRow.js, web twin: circleMij's card): one line per kind of value
                and per place, each taken off by a tap */}
            {p.sentUnasked ? ((row) => (
              <View style={styles.firstContact}>
                <Text style={styles.entryKey}>{t(row.labelKey)}</Text>
                {row.entries.map((e) => (
                  <View key={e.kind}>
                    <Text style={styles.inherit}>{sentUnaskedLine(e, { t })}</Text>
                    <Pressable accessibilityRole="button" style={styles.choice} testID={`mij-sent-unasked-${p.id}-${e.kind}`}
                      onPress={async () => { try { await callSkill(e.remove.app, e.remove.opId, e.remove.args); } catch { /* the model shows what holds */ } await load(); }}>
                      <Text style={styles.choiceText}>{t(row.removeKey)}</Text>
                    </Pressable>
                  </View>
                ))}
              </View>
            ))(p.sentUnasked) : null}
          </View>
        ))}

        {/* dashed potential-action card: a new persona (createProfile) */}
        {personaForm ? (
          <View style={[styles.card, styles.form]}>
            <ThemedTextInput
              style={styles.input}
              value={personaForm.name}
              placeholder={t('circle.mij.new_persona_ph')}
              placeholderTextColor={theme.color.inkSoft}
              onChangeText={(v) => setPersonaForm((f) => ({ ...(f ?? {}), name: v }))}
              testID="mij-new-persona-name"
            />
            {/* what you offer — also as this persona? Off by default: a work persona must not silently 'offer' your gardening */}
            <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: personaForm.takeOfferings === true }}
              onPress={() => setPersonaForm((f) => ({ ...(f ?? {}), takeOfferings: !(f?.takeOfferings === true) }))}
              testID="mij-new-persona-offerings">
              <Text style={styles.value}>{`${personaForm.takeOfferings === true ? '☑' : '☐'} ${t('circle.mij.new_persona_offerings', { name: (personaForm.name ?? '').trim() || t('circle.mij.new_persona_offerings_unnamed') })}`}</Text>
            </Pressable>
            <View style={styles.formActions}>
              <Pressable style={styles.btnPrimary} accessibilityRole="button" onPress={onCreatePersona} testID="mij-new-persona-create">
                <Text style={styles.btnPrimaryText}>{t('circle.mij.new_persona_create')}</Text>
              </Pressable>
              <Pressable style={styles.btnGhost} accessibilityRole="button" onPress={() => setPersonaForm(null)}>
                <Text style={styles.btnGhostText}>{t('circle.mij.new_persona_cancel')}</Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <Pressable style={styles.addDashed} accessibilityRole="button" onPress={() => setPersonaForm({ name: '' })} testID="mij-new-persona">
            <Text style={styles.addDashedText}>{t('circle.mij.new_persona')}</Text>
          </Pressable>
        )}
      </Section>

      {/* ── 3 · PER CIRCLE — wie ziet wat (stacked cards, mobile idiom) ────── */}
      <Section eyebrowKey="circle.mij.circles_eyebrow" taglineKey="circle.mij.circles_tagline">
        {!(model.circles || []).length ? (
          <Text style={styles.empty}>{t('circle.mij.no_circles')}</Text>
        ) : null}
        {(model.circles || []).map((circle) => {
          let prevPersona = null;
          return (
            <View key={circle.circleId} style={styles.card} testID={`mij-circle-${circle.circleId}`}>
              <Text style={styles.cardName}>{circle.name}</Text>
              {circle.chosenName ? <Text style={styles.calledHere}>{t('circle.mij.called_here', { name: circle.chosenName })}</Text> : null}
              {!circle.rows.length ? (
                <Text style={styles.empty}>{t('circle.mij.nothing_shared')}</Text>
              ) : null}
              {/* …and TAKING IT BACK (web parity): nothing is disclosed here any more, but the circle still
                  holds what was said last time, so this is the one place the withdrawal can be pushed. Same op as
                  sharing — an empty release is a real statement the lane carries as a clear — with its own word. */}
              {circle.canWithdraw ? (
                <View style={styles.sharePersonaLine}>
                  <Pressable
                    style={styles.btnQuiet}
                    accessibilityRole="button"
                    testID={`mij-stop-sharing-${circle.circleId}`}
                    disabled={shareState[`${circle.circleId}:stop`] === 'sharing'}
                    onPress={() => onShareToCircle(circle.circleId, model.defaultId, { stop: true })}
                  >
                    <Text style={styles.btnQuietText}>{t('circle.mij.stop_sharing')}</Text>
                  </Pressable>
                  {shareState[`${circle.circleId}:stop`] ? (
                    <Text style={styles.shareStatus}>
                      {saidFor(shareState[`${circle.circleId}:stop`], true)}
                    </Text>
                  ) : null}
                </View>
              ) : null}
              {circle.rows.map((r, i) => {
                const firstOfGroup = r.personaId !== prevPersona;
                prevPersona = r.personaId;
                const sk = `${circle.circleId}:${r.personaId}`;
                const req = circle.charter?.requests.find((cr) => cr.key === r.key);
                return (
                  <View key={`${r.personaId}:${r.key}:${i}`} style={styles.shareRow}>
                    {firstOfGroup ? (
                      <View style={styles.sharePersonaLine}>
                        <Text style={styles.sharePersona}>{r.personaName}</Text>
                        <Pressable
                          style={styles.btnQuiet}
                          accessibilityRole="button"
                          disabled={shareState[sk] === 'sharing'}
                          onPress={() => onShareToCircle(circle.circleId, r.personaId)}
                        >
                          <Text style={styles.btnQuietText}>{t('circle.aboutme.share_to_circle')}</Text>
                        </Pressable>
                        {shareState[sk] ? (
                          <Text style={styles.shareStatus}>
                            {saidFor(shareState[sk])}
                          </Text>
                        ) : null}
                      </View>
                    ) : null}
                    <View style={styles.shareKeyLine}>
                      <Text style={styles.key}>
                        {keyLabel(r.key)}
                        {mediaRefusedHere(r.key, circle.circleId, canCarryMedia) ? ` — ${t('circle.mij.picture_not_here')}` : ''}
                      </Text>
                      <Text style={styles.levelCell}>{r.rung ? rungLabel(r.rung) : t('circle.mij.level_all')}</Text>
                      <Text style={r.released != null ? styles.released : styles.releasedEmpty}>
                        {(r.l10n && r.released != null ? trOr(`${r.l10n}.${r.released}`, r.released) : r.released) ?? '—'}
                      </Text>
                      <Text style={styles.charterCell}>
                        {req
                          ? t('circle.mij.charter_max', { rung: req.maxRung ? rungLabel(req.maxRung) : '' }).trim()
                          : (circle.charter ? '' : t('circle.mij.charter_none'))}
                      </Text>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={t('circle.mij.share_remove', { key: r.key })}
                        style={styles.removeBtn}
                        onPress={() => onToggleDisclosure(circle.circleId, r.key, false, r.personaId)}
                      >
                        <Text style={styles.removeText}>×</Text>
                      </Pressable>
                    </View>
                  </View>
                );
              })}

              {/* dashed add-affordance: share one more general-persona property here */}
              {circle.addable.length ? (
                addShareFor === circle.circleId ? (
                  <View style={styles.editorRow}>
                    {circle.addable.map((key) => (
                      <Pressable
                        key={key}
                        style={styles.bucket}
                        accessibilityRole="button"
                        onPress={() => onToggleDisclosure(circle.circleId, key, true, model.defaultId)}
                      >
                        <Text style={styles.bucketText}>{keyLabel(key)}</Text>
                      </Pressable>
                    ))}
                  </View>
                ) : (
                  <Pressable style={styles.addDashed} accessibilityRole="button" onPress={() => setAddShareFor(circle.circleId)}>
                    <Text style={styles.addDashedText}>{t('circle.mij.share_add')}</Text>
                  </Pressable>
                )
              ) : null}
              {/* "USE FOR MATCHING", a line per driver (the model's `matching` rows): off · quiet · notify. About what THIS
                  phone compares with what is posted here, whether or not the circle sees the driver. */}
              {circle.matching?.length ? (
                <View style={styles.matching} testID={`mij-matching-${circle.circleId}`}>
                  <Text style={styles.matchingTitle}>{t('circle.mij.matching_title', { circle: circle.name })}</Text>
                  <Text style={styles.matchingNote}>{t('circle.mij.matching_note')}</Text>
                  {circle.matching.map((m) => (
                    <View key={m.key} style={styles.matchingRow}>
                      <Text style={styles.matchingWhat}>{m.text}</Text>
                      <View style={styles.matchingModes} accessibilityLabel={t('circle.mij.matching_for', { what: m.text })}>
                        {MATCH_MODES.map((mode) => (
                          <Pressable key={mode} accessibilityRole="button" accessibilityState={{ selected: mode === m.mode }}
                            style={[styles.matchingMode, mode === m.mode && styles.matchingModeActive]}
                            onPress={() => onSetMatchMode(circle.circleId, m.key, mode, m.personaId)} testID={`mij-match-${circle.circleId}-${m.key}-${mode}`}>
                            <Text style={[styles.matchingModeText, mode === m.mode && styles.matchingModeTextActive]}>{t(`circle.mij.match_mode.${mode}`)}</Text>
                          </Pressable>
                        ))}
                      </View>
                      {!m.chosen ? <Text style={styles.matchingNote}>{t('circle.mij.matching_usual')}</Text> : null}
                    </View>
                  ))}
                </View>
              ) : null}
              {/* "PEOPLE MAY ASK ME", a line per offering this circle sees (the model's `asking` rows): on or off. It decides
                  where a question about it lands, not who may write. */}
              {circle.asking?.length ? (
                <View style={styles.matching} testID={`mij-asking-${circle.circleId}`}>
                  <Text style={styles.matchingTitle}>{t('circle.mij.asking_title', { circle: circle.name })}</Text>
                  <Text style={styles.matchingNote}>{t('circle.mij.asking_note')}</Text>
                  {circle.asking.map((a) => (
                    <View key={a.key} style={styles.matchingRow}>
                      <Text style={styles.matchingWhat}>{a.text}</Text>
                      <View style={styles.matchingModes} accessibilityLabel={t('circle.mij.asking_for', { what: a.text })}>
                        {[false, true].map((on) => (
                          <Pressable key={String(on)} accessibilityRole="button" accessibilityState={{ selected: on === a.on }}
                            style={[styles.matchingMode, on === a.on && styles.matchingModeActive]}
                            onPress={() => onSetMayAsk(circle.circleId, a.key, on, a.personaId)} testID={`mij-ask-${circle.circleId}-${a.key}-${on ? 'on' : 'off'}`}>
                            <Text style={[styles.matchingModeText, on === a.on && styles.matchingModeTextActive]}>{t(`circle.mij.may_ask.${on ? 'yes' : 'no'}`)}</Text>
                          </Pressable>
                        ))}
                      </View>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
          );
        })}
        {/* the labels stopped with "not for me" under a match, with the way back; this phone only */}
        {stoppedLabels.length ? (
          <View style={styles.matching} testID="mij-stopped-labels">
            <Text style={styles.matchingTitle}>{t('circle.match.stopped_title')}</Text>
            {stoppedLabels.map((label) => (
              <Pressable key={label} accessibilityRole="button" style={styles.matchingMode} onPress={() => onResumeLabel(label)} testID={`mij-resume-${label}`}>
                <Text style={styles.matchingModeText}>{t('circle.match.stopped_resume', { label })}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
      </Section>
    </ScrollView>
  );
}

const makeStyles = (theme) => {
  const c = theme.color;
  return StyleSheet.create({
  root: { gap: theme.space.xl, paddingBottom: theme.space.xl * 2, paddingHorizontal: 2 },
  empty: { fontSize: 13, color: c.inkSoft, fontStyle: 'italic' },

  /* bulletin section chrome */
  section: { gap: theme.space.sm + 2 },
  sectionHead: { borderTopWidth: 3, borderTopColor: c.ink, paddingTop: 6, flexDirection: 'row', alignItems: 'baseline', gap: theme.space.sm + 2, flexWrap: 'wrap' },
  eyebrow: { fontFamily: theme.font.mono, fontSize: 11, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 1.3, color: c.accentInk },
  tagline: { fontSize: 12, fontStyle: 'italic', color: c.inkSoft },

  /* section-1 panel */
  panel: { backgroundColor: c.card, borderWidth: 2, borderColor: c.ink, paddingVertical: theme.space.md, paddingHorizontal: theme.space.md + 2, gap: theme.space.sm },
  propRow: { paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: c.line, gap: 6 },
  /* section-1 profile picture row */
  picRow: { flexDirection: 'row', alignItems: 'center', gap: theme.space.sm + 2, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: c.line },
  picBtn: { marginLeft: 'auto' },
  picPreview: { width: 56, height: 56, borderRadius: 4, borderWidth: 1, borderColor: c.ink, backgroundColor: c.paper },
  picPlaceholder: { alignItems: 'center', justifyContent: 'center', borderStyle: 'dashed', borderColor: c.inkSoft },
  picPlaceholderText: { fontSize: 10, color: c.inkSoft, textAlign: 'center' },
  propLine: { flexDirection: 'row', alignItems: 'baseline', gap: theme.space.sm + 2, flexWrap: 'wrap' },
  key: { fontFamily: theme.font.mono, fontSize: 10.5, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.8, color: c.ink },
  valueBtn: { flexShrink: 1 },
  value: { fontSize: 13.5, fontWeight: '700', color: c.ink },
  valueUnset: { fontWeight: '400', fontStyle: 'italic', color: c.inkSoft },
  ladder: { fontFamily: theme.font.mono, fontSize: 10, color: c.inkSoft, marginLeft: 'auto' },
  editorRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center', paddingVertical: 4 },
  input: { minWidth: 140, flexGrow: 1, fontSize: 13, paddingVertical: 6, paddingHorizontal: theme.space.sm, borderWidth: 1, borderColor: c.ink, backgroundColor: c.paper, color: c.ink },
  bucket: { paddingVertical: 5, paddingHorizontal: 10, borderWidth: 1, borderColor: c.line, backgroundColor: c.paper },
  bucketActive: { borderColor: c.accent, backgroundColor: c.accent },
  bucketText: { fontSize: 12, color: c.ink },
  bucketTextActive: { color: c.accentContrast, fontWeight: '600' },
  btnPrimary: { paddingVertical: 6, paddingHorizontal: theme.space.md, backgroundColor: c.accent, borderWidth: 1, borderColor: c.accent },
  btnPrimaryText: { fontSize: 12, fontWeight: '700', color: c.accentContrast },
  btnGhost: { paddingVertical: 6, paddingHorizontal: theme.space.md, borderWidth: 1, borderColor: c.line },
  btnGhostText: { fontSize: 12, color: c.inkSoft },
  btnQuiet: { paddingVertical: 3, paddingHorizontal: theme.space.sm, borderWidth: 1, borderColor: c.line },
  btnQuietText: { fontSize: 11, color: c.ink },

  /* offerings/driver chips */
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { flexDirection: 'row', alignItems: 'baseline', gap: 6, borderWidth: 1, borderColor: c.ink, backgroundColor: c.paper, paddingVertical: 3, paddingHorizontal: theme.space.sm },
  chipText: { fontSize: 12.5, fontWeight: '700', color: c.ink },
  chipTag: { fontFamily: theme.font.mono, fontSize: 10, color: c.inkSoft },
  chipBadge: { fontFamily: theme.font.mono, fontSize: 10, color: c.accentInk },
  matching: { marginTop: theme.space.sm, gap: 6 },
  matchingTitle: { fontSize: 13, fontWeight: '700', color: c.ink },
  matchingNote: { fontSize: 11.5, color: c.inkSoft },
  matchingRow: { paddingVertical: 4, borderTopWidth: 1, borderTopColor: c.line, gap: 4 },
  matchingWhat: { fontSize: 13, color: c.ink },
  matchingModes: { flexDirection: 'row' },
  matchingMode: { borderWidth: 1, borderColor: c.ink, backgroundColor: c.paper, paddingVertical: 4, paddingHorizontal: 10, marginRight: -1 },
  matchingModeActive: { backgroundColor: c.ink },
  matchingModeText: { fontSize: 12, color: c.ink },
  matchingModeTextActive: { color: c.paper },
  labels: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  labelsNote: { width: '100%', fontSize: 11.5, color: c.inkSoft },
  label: { borderWidth: 1, borderColor: c.ink, backgroundColor: c.paper, paddingVertical: 3, paddingHorizontal: theme.space.sm },
  labelOff: { borderStyle: 'dashed', borderColor: c.inkSoft },
  labelText: { fontFamily: theme.font.mono, fontSize: 11, color: c.ink },
  labelTextOff: { color: c.inkSoft, textDecorationLine: 'line-through' },

  /* dashed add-affordances (potential-action grammar) */
  addDashed: { borderWidth: 1.5, borderStyle: 'dashed', borderColor: c.inkSoft, paddingVertical: theme.space.sm, paddingHorizontal: theme.space.md, alignSelf: 'flex-start' },
  addDashedText: { fontSize: 12.5, color: c.inkSoft },
  form: { gap: 6 },
  formActions: { flexDirection: 'row', gap: 6 },

  /* section-2 persona cards */
  card: { backgroundColor: c.card, borderWidth: 2, borderColor: c.ink, paddingVertical: 10, paddingHorizontal: theme.space.md, gap: 6 },
  cardRoot: { borderColor: c.accentInk },
  cardHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: theme.space.sm },
  cardName: { fontSize: 14, fontWeight: '800', color: c.ink },
  calledHere: { fontSize: 12, color: c.ink, opacity: 0.75, marginTop: 2 },
  cardTag: { fontFamily: theme.font.mono, fontSize: 9.5, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.8, color: c.card, backgroundColor: c.accentInk, paddingVertical: 2, paddingHorizontal: 6, overflow: 'hidden' },
  entry: { flexDirection: 'row', alignItems: 'baseline', gap: theme.space.sm, paddingVertical: 3, borderBottomWidth: 1, borderBottomColor: c.line },
  firstContact: { gap: 4, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: c.line },
  choice: { paddingVertical: 8, paddingHorizontal: 10, borderWidth: 1, borderColor: c.line, borderRadius: 6 },
  choiceOn: { borderColor: c.ink },
  choiceText: { fontSize: 13, color: c.ink },
  choiceTextOn: { fontWeight: '600' },
  entryKey: { fontFamily: theme.font.mono, fontSize: 10, textTransform: 'uppercase', letterSpacing: 0.6, color: c.inkSoft, flexBasis: '38%' },
  entryOwn: { flexDirection: 'row', alignItems: 'baseline', gap: 6, flexShrink: 1 },
  ownMark: { fontFamily: theme.font.mono, fontSize: 9.5, fontWeight: '800', letterSpacing: 0.8, color: c.accentInk },
  ownValue: { fontSize: 12.5, fontWeight: '700', color: c.ink },
  inherit: { fontSize: 12.5, color: c.inkSoft },
  absent: { fontFamily: theme.font.mono, fontSize: 12.5, color: c.inkSoft },

  /* section-3 per-circle share cards */
  shareRow: { gap: 2, paddingVertical: 3, borderBottomWidth: 1, borderBottomColor: c.line },
  sharePersonaLine: { flexDirection: 'row', alignItems: 'center', gap: theme.space.sm, flexWrap: 'wrap' },
  sharePersona: { fontSize: 12.5, fontWeight: '700', color: c.ink },
  shareKeyLine: { flexDirection: 'row', alignItems: 'baseline', gap: theme.space.sm, flexWrap: 'wrap' },
  levelCell: { fontFamily: theme.font.mono, fontSize: 11, color: c.ink },
  released: { fontSize: 12.5, fontWeight: '700', color: c.ink },
  releasedEmpty: { fontSize: 12.5, fontStyle: 'italic', color: c.inkSoft },
  charterCell: { fontFamily: theme.font.mono, fontSize: 11, color: c.inkSoft },
  removeBtn: { marginLeft: 'auto', paddingHorizontal: 4 },
  removeText: { fontSize: 13, color: c.inkSoft },
  shareStatus: { fontSize: 11, color: c.inkSoft, flexShrink: 1 },
  });
};
