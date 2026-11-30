/**
 * **Platform: RN**.  Mobile parity for
 * src/web/wizards/createGroupWizard.js.
 *
 * 5-step flow:
 *   1. Identity — name, groupId, purpose, tags
 *   2. Governance — accessPolicy, leavePolicy
 *   3. Rules — rulesText, conflictPolicy
 *   4. Tech — keyRotationMode, rotationDays, inviteExpiresInHours,
 *             storagePolicy, optional groupPodUri
 *   5. Review — read-only summary + create button
 *
 * Shares src/core/wizards/createGroupState.js with web.
 */
import React, { useState, useCallback, useMemo, useEffect } from 'react';
import { Modal, View, ScrollView, StyleSheet, Pressable, Text } from 'react-native';

import {
  ACCESS_POLICIES, LEAVE_POLICIES, CONFLICT_POLICIES, STORAGE_POLICIES, storageChoices,
  KEY_ROTATION_MODES,
  REVIEW_STEP, nextCreateStep, prevCreateStep, createStepDots, setAdvanced, withCreateDefaults, purposeOrDefault,
  REVEAL_POLICIES, setRevealPolicy, revealPolicyLabelKey,
  initialState, labelOf,
  buildRulesObjectFromState, finalSubmit, encodeMembershipCodeUrl, withinMs, POLICY_WRITE_BOUND_MS,
  newOfferingRow, OFFERING_AXES,
  // N1+E8 — kind picker + neighbourhood size/chat advice + policy patch.
  CREATE_KIND_CHOICES, chooseKind, setSize, setStoragePolicy, setChatEnabled, chatAdvice, policyPatchFromState,
  LLM_TOOL_CHOICES, AGENTS_CHOICES, FEATURE_CHOICES, setLlmTool, setAgents, setConsensus, setFeature,
  // N3 — extra role templates (admin opt-in).
  ROLE_TEMPLATE_IDS, toggleRole,
  // The persona the circle is founded as (web parity).
  loadPersonas, withPersonas, founderPersonaName, personaLabel,
  // The circle's id comes from its founder (web parity, L126).
  resolveFounderKey, newFounderCircleId,
  // The founder's handle, asked only when their profile has none (the join wizard's field and checks).
  loadFounderHandle, founderHandleSuggestionsFor, identityComplete,
} from '../../core/wizards/createGroupState.js';
import { RULES_QUESTIONS } from '../../v2/circleRules.js';
import { attachConsequences } from '../../v2/optionConsequences.js';
import { ROLE_TEMPLATES } from '../../v2/roleTemplates.js';
// B5 — web ≡ mobile: the same two imports the web wizard uses for the same field.
import { markAxisTouched } from '../../v2/circleTemplates.js';
import { INVITE_REDEMPTION_SYSTEM_CAP } from '@onderling-app/pinboard/lib/inviteCeiling';

import {
  Steps, Body, Field, Textarea, RadioGroup, Checkbox, HandleField, Actions, ErrorBanner, Submitting, ReviewList, Warn, WizardTheme,
} from './_kit.js';
import { wizardPalette } from './_palette.js';

export default function CreateGroupWizardModal({
  visible, callSkill, onClose, onDispatched, t,
  // Optional: () => string|null — caller's peer address.  Embedded in
  // the invite URL so the joiner can peer-redeem when their substrate
  // has no local copy of the code (cross-device).
  getMyPeerAddr,
  // N1+E8 — optional (groupId, patch) => Promise persister; writes the
  // wizard's chosen policy (incl. neighbourhood chat-off) onto the new circle.
  persistPolicy,
  // The host's theme (optional) — the sheet and its kit follow it; absent ⇒ the previous light values.
  theme,
  // Optional: (circleId, personaId) => Promise — says the founding persona's release on the new circle (the
  // shell's seam; web's `shareFounderRelease`). Absent ⇒ nothing is released, as before.
  shareFounderRelease,
  // what the host knows: no connected pod → the radio offers only a normal circle, and the create makes one (web parity)
  podConnected,
}) {
  const styles = useMemo(() => sheetStyles(theme), [theme]);
  const [state, setState] = useState(() => (typeof podConnected === 'boolean' ? { ...initialState(), podConnected } : initialState()));
  // Which persona founds the circle: the join wizard's list, read once. The default stays chosen meanwhile.
  useEffect(() => {
    let active = true;
    loadPersonas({ callSkill }).then((personas) => { if (active) setState((s) => withPersonas(s, personas)); }).catch(() => {});
    return () => { active = false; };
  }, [callSkill]);
  // THE ID COMES FROM THE FOUNDER, derived once at mount — never from the name, and never typed (L126). It was
  // `slugify(name)` here, with an editable id field: two people who both called their circle "Proeftuin" held one
  // id, and a device that learned of both merged them. Web closed that on 2026-08-28; this wizard never followed.
  // Until the founder is known the Next button stays off — a circle with no founder is not created at all.
  useEffect(() => {
    let active = true;
    resolveFounderKey({ getMyPeerAddr, callSkill }).then((key) => {
      if (!active || !key) return;
      setState((s) => (s.groupId ? s : { ...s, groupId: newFounderCircleId(key) }));
    }).catch(() => {});
    return () => { active = false; };
  }, [callSkill]);   // not `getMyPeerAddr`: the shells pass an inline arrow, new on every render — read once is the point
  // Does the founder need a handle? Read once on open; a founder without one reached every member as `peer-xxxxxx`.
  useEffect(() => {
    let active = true;
    loadFounderHandle({ callSkill }).then((r) => { if (active) setState((s) => ({ ...s, ...r })); }).catch(() => {});
    return () => { active = false; };
  }, [callSkill]);
  const setStep = useCallback((n) => setState((s) => ({ ...s, step: n })), []);
  const updateName = useCallback((name) => setState((s) => ({ ...s, name })), []);

  const onCreate = useCallback(async () => {
    // what the short path did not ask is filled in now, so the circle and its invite carry it (never an empty purpose)
    let next = { ...withCreateDefaults(state, t), submitting: true, submitError: null };
    setState(next);
    const { result, state: after } = await finalSubmit({ state: next, callSkill, shareRelease: shareFounderRelease });
    setState({ ...after, successResult: result ?? null });
    // The invite goes out FIRST — the circle exists, and sharing it is the next thing the founder does. Everything
    // after it is bookkeeping the wizard must not wait on unbounded (walk 2026-10-09: ~3 min of "Creating circle…").
    if (result && typeof onDispatched === 'function') {
      // 2026-05-27 (Bundle I).  Surface the invite URL + a scannable QR
      // so the admin can share the circle right away — the web wizard's
      // success-screen path, ported to mobile.  Build the same
      // onderling-invite:// URL the web emits + send it back as a
      // `record`-shape reply; ChatScreen's record-bubble auto-renders
      // a QR for QR-prefixed field values.
      const adminPeerAddr = (typeof getMyPeerAddr === 'function') ? (getMyPeerAddr() ?? null) : null;
      const rules    = buildRulesObjectFromState(after);
      const enriched = { ...result, adminPeerAddr, rules };
      const inviteUrl = encodeMembershipCodeUrl(enriched);

      try {
        onDispatched({
          ok: true,
          kind: 'record',
          title: (typeof t === 'function')
            ? t('chat.circle_created', { name: after.name })
            : `✓ Circle "${after.name}" created.`,
          payload: {
            inviteUrl,
            groupId:   enriched.groupId,
            code:      enriched.code,
            expiresAt: enriched.expiresAt,
          },
          followUps: [
            '/share-my-contact',
            `/post "Welkom in ${after.name}!"`,
            '/group-members',
          ],
          // Keep the legacy `message` + raw result for backwards-compat
          // (web wizard's onDispatched still consumes the text path).
          message: (typeof t === 'function')
            ? t('chat.circle_created', { name: after.name })
            : `✓ Circle "${after.name}" created.`,
          ...enriched,
        });
      } catch {}
    }
    // N1+E8 — persist the chosen policy (features incl. neighbourhood chat-off,
    // reveal/pod/llm/agents/consensus) so the new circle opens with the
    // right surfaces.  Best-effort; creation already succeeded. Bounded: it is a
    // local write, and a stuck one must not hold the wizard open.
    if (result && typeof persistPolicy === 'function') {
      try { await withinMs(persistPolicy(result.groupId, policyPatchFromState(after)), POLICY_WRITE_BOUND_MS); }
      // The bound stops the WAIT, not the write: a write still running finishes in the background (walked 2026-10-09: >3 s
      // on an emulator, and the circle opened with its template's tabs). Only a write that FAILED leaves the policy unset.
      catch (err) { console.warn(`[create] the circle's policy write is still running or failed: ${err?.message ?? err}`); }
    }
    if (result) onClose?.();
  }, [state, callSkill, onDispatched, onClose, persistPolicy, shareFounderRelease]);

  const canAdvance1 = identityComplete(state);
  // the shared path: name → review, or every step with "Geavanceerd" open — the dots are the steps walked
  const dots = createStepDots(state);
  const nextStep = nextCreateStep(state);

  return (
    <WizardTheme theme={theme}>
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable
          style={styles.sheet}
          onPress={(e) => e.stopPropagation()}
          testID="create-group-wizard"
        >
          <Steps labels={dots.map((d) => t(d.labelKey))} current={dots.findIndex((d) => d.step === state.step) + 1} />
          <ScrollView style={styles.scroll}>
            {state.step === 1 && (
              <Body title={t('circle.wizard.create.step_identity')} intro={t('circle.wizard.create.step_identity_intro')}>
                <Field
                  label={t('circle.wizard.create.name')}
                  value={state.name}
                  onChangeText={updateName}
                  placeholder={t('circle.wizard.create.name_placeholder')}
                  testID="create-group-name"
                />
                {state.needsHandle ? (
                  <HandleField
                    t={t}
                    value={state.handle}
                    onChange={(v) => setState((s) => ({ ...s, handle: v }))}
                    suggestions={founderHandleSuggestionsFor(state)}
                    // Under the circle's own name, "Name" read twice: here it is the person's own name, which every
                    // circle sees (setMyHandle sets the profile), so the hint is the Today name card's sentence.
                    label={t('circle.wizard.create.your_name')}
                    hint={t('circle.vandaag.onboarding_handle_hint')}
                  />
                ) : null}
                {/* THE KIND AND THE PURPOSE, asked here and never assumed (web twin): the kind's template fills what the
                    circle can do; its sentence goes into the purpose field as a suggestion the person sees and can change
                    ("other": none). A neighbourhood also asks its size, with the chat advice. */}
                <View testID="create-group-kind">
                  <RadioGroup
                    label={t('circle.kindPicker')}
                    value={state.kind ?? null}
                    options={attachConsequences('kind',
                      CREATE_KIND_CHOICES.map((k) => ({ id: k, label: t(`circle.kind.${k}`) })), t)}
                    onChange={(k) => setState((s) => chooseKind(s, k, t))}
                    consequenceLabel={t('common.consequences')}
                  />
                </View>
                {state.kind === 'neighbourhood' && (
                  <>
                    <RadioGroup
                      label={t('circle.size.label')}
                      value={state.size ?? null}
                      options={attachConsequences('size', [
                        { id: 'small', label: t('circle.size.small') },
                        { id: 'large', label: t('circle.size.large') },
                      ], t)}
                      onChange={(sz) => setState((s) => setSize(s, sz))}
                      consequenceLabel={t('common.consequences')}
                    />
                    {chatAdvice(state).reasonKey ? (
                      <Warn>{t(chatAdvice(state).reasonKey)}</Warn>
                    ) : null}
                    <Checkbox
                      label={t('circle.chatToggle')}
                      checked={!!state.features?.chat}
                      onToggle={() => setState((s) => setChatEnabled(s, !s.features?.chat))}
                      testID="create-group-chat-toggle"
                    />
                  </>
                )}
                <Field
                  label={t('circle.wizard.create.purpose')}
                  value={state.purpose}
                  onChangeText={(v) => setState((s) => ({ ...s, purpose: v }))}
                  placeholder={t('circle.wizard.create.purpose_placeholder')}
                  testID="create-group-purpose"
                />
                {/* EVERYTHING ELSE behind one fold: who founds it, who sees whose name, its tags — and, opened, the
                    further steps. Closed, the defaults stand and Next goes to the review. */}
                <Pressable accessibilityRole="button" accessibilityState={{ expanded: state.advanced === true }}
                  onPress={() => setState((s) => setAdvanced(s, !(s.advanced === true)))} testID="create-group-advanced">
                  <Text style={styles.foldHead}>{`${state.advanced ? '▾' : '▸'} ${t('circle.wizard.create.advanced')}`}</Text>
                </Pressable>
                {state.advanced ? (
                  <>
                    <Text style={styles.podDisclosure}>{t('circle.wizard.create.advanced_hint')}</Text>
                    {/* who sees whose name: per pair unless chosen here — never widened by the kind */}
                    <RadioGroup
                      label={t('circle.wizard.create.reveal_label')}
                      value={state.revealPolicy}
                      options={attachConsequences('revealPolicy', REVEAL_POLICIES.map((p) => ({ id: p.id, label: t(p.labelKey) })), t)}
                      onChange={(v) => setState((s) => setRevealPolicy(s, v))}
                      consequenceLabel={t('common.consequences')}
                    />
                    {state.personas.length > 0 && (
                      <>
                        <RadioGroup
                          label={t('circle.wizard.create.persona.label')}
                          value={state.persona ?? ''}
                          onChange={(id) => setState((s) => ({ ...s, persona: id || null }))}
                          options={[
                            { id: '', label: t('circle.wizard.create.persona.minimal') },
                            ...state.personas.map((p) => ({
                              id: p.id,
                              label: personaLabel(p, t),
                            })),
                          ]}
                        />
                        <Text style={styles.podDisclosure} testID="create-founder-persona-hint">
                          {t('circle.wizard.create.persona.hint')}
                        </Text>
                      </>
                    )}
                    <Field
                      label={t('circle.wizard.create.tags')}
                      value={state.tags}
                      onChangeText={(v) => setState((s) => ({ ...s, tags: v }))}
                      placeholder={t('circle.wizard.create.tags_placeholder')}
                    />
                  </>
                ) : null}
              </Body>
            )}
            {state.step === 2 && (
              <Body title={t('circle.wizard.create.step_members')} intro={t('circle.wizard.create.step_members_intro')}>
                <RadioGroup
                  label={t('circle.wizard.create.access')}
                  value={state.accessPolicy}
                  options={attachConsequences('accessPolicy', ACCESS_POLICIES, t)}
                  onChange={(v) => setState((s) => ({ ...s, accessPolicy: v }))}
                  consequenceLabel={t('common.consequences')}
                />
                <RadioGroup
                  label={t('circle.wizard.create.leave')}
                  value={state.leavePolicy}
                  options={attachConsequences('leavePolicy', LEAVE_POLICIES, t)}
                  onChange={(v) => setState((s) => ({ ...s, leavePolicy: v }))}
                  consequenceLabel={t('common.consequences')}
                />
                {/* N3 — extra role templates (admin opt-in). */}
                <Text style={styles.roleHeading}>{t('role.extraRolesLabel')}</Text>
                <Text style={styles.roleHint}>{t('role.extraRolesHint')}</Text>
                {ROLE_TEMPLATE_IDS.map((tid) => {
                  const tpl = ROLE_TEMPLATES[tid];
                  const checked = Array.isArray(state.extraRoles) && state.extraRoles.includes(tid);
                  return (
                    <View key={tid}>
                      <Checkbox
                        label={t(tpl.labelKey)}
                        checked={checked}
                        onToggle={() => setState((s) => toggleRole(s, tid))}
                        testID={`create-group-role-${tid}`}
                      />
                      <Text style={styles.roleDesc}>{t(tpl.descKey)}</Text>
                    </View>
                  );
                })}
              </Body>
            )}
            {state.step === 3 && (
              <Body title={t('circle.wizard.create.step_rules')} intro={t('circle.wizard.create.step_rules_intro')}>
                {/* 5.5a — structured v2 rules doc.  Step 1 captured `purpose`
                    already, so we ask the other five questions here.  Question
                    text comes from the same locale block the consent screen uses. */}
                {RULES_QUESTIONS.filter((q) => q.key !== 'purpose').map((q) => (
                  <Textarea
                    key={q.key}
                    label={(typeof t === 'function'
                      ? t(`circle.rules.q.${q.key}`)
                      : q.key) + (q.required ? ' *' : '')}
                    value={state.rulesDoc[q.key] ?? ''}
                    onChangeText={(v) => setState((s) => ({
                      ...s,
                      rulesDoc: { ...s.rulesDoc, [q.key]: v },
                    }))}
                    rows={3}
                  />
                ))}
                <RadioGroup
                  label={t('circle.wizard.create.conflict')}
                  value={state.conflictPolicy}
                  options={attachConsequences('conflictPolicy', CONFLICT_POLICIES, t)}
                  onChange={(v) => setState((s) => ({ ...s, conflictPolicy: v }))}
                  consequenceLabel={t('common.consequences')}
                />
              </Body>
            )}
            {/* 5.5c — Offerings step (slotted between Rules and Tech). */}
            {state.step === 4 && (
              <Body title={t('circle.wizard.create.step_offerings')} intro={t('circle.wizard.create.step_offerings_intro')}>
                {state.offerings.map((row, i) => (
                  <View key={i} style={{ borderWidth: 1, borderColor: wizardPalette(theme).rail, borderRadius: 6, padding: 10, marginBottom: 10 }}>
                    <Field
                      label={t('circle.wizard.create.offering_name')}
                      value={row.name}
                      onChangeText={(v) => setState((s) => {
                        const offerings = s.offerings.slice();
                        offerings[i] = { ...offerings[i], name: v };
                        return { ...s, offerings };
                      })}
                      placeholder={t('circle.wizard.create.offering_placeholder')}
                    />
                    {Object.keys(OFFERING_AXES).map((axis) => (
                      <RadioGroup
                        key={axis}
                        label={axis}
                        value={row[axis]}
                        options={attachConsequences(axis,
                          OFFERING_AXES[axis].map((id) => ({ id, label: id })), t)}
                        onChange={(v) => setState((s) => {
                          const offerings = s.offerings.slice();
                          offerings[i] = { ...offerings[i], [axis]: v };
                          return { ...s, offerings };
                        })}
                        consequenceLabel={t('common.consequences')}
                      />
                    ))}
                    <Pressable
                      onPress={() => setState((s) => ({ ...s, offerings: s.offerings.filter((_, j) => j !== i) }))}
                    >
                      <Text style={{ color: wizardPalette(theme).info, marginTop: 4 }}>{t('circle.wizard.create.offering_remove_row')}</Text>
                    </Pressable>
                  </View>
                ))}
                <Pressable
                  onPress={() => setState((s) => ({ ...s, offerings: [...s.offerings, newOfferingRow()] }))}
                >
                  <Text style={{ color: wizardPalette(theme).info }}>{t('circle.wizard.create.offering_add')}</Text>
                </Pressable>
              </Body>
            )}
            {state.step === 5 && (
              <Body title={t('circle.wizard.create.step_tech')} intro={t('circle.wizard.create.step_tech_intro')}>
                <RadioGroup
                  label={t('circle.wizard.create.rotation_mode')}
                  value={state.keyRotationMode}
                  options={KEY_ROTATION_MODES}
                  onChange={(v) => setState((s) => ({ ...s, keyRotationMode: v }))}
                />
                <Field
                  label={t('circle.wizard.create.rotation_days')}
                  hint={t('circle.wizard.create.rotation_days_hint')}
                  value={String(state.rotationDays)}
                  onChangeText={(v) => setState((s) => ({ ...s, rotationDays: Number(v) || 30 }))}
                  placeholder="30"
                />
                <Field
                  label={t('circle.wizard.create.invite_expiry')}
                  hint={t('circle.wizard.create.invite_expiry_hint')}
                  value={String(state.inviteExpiresInHours)}
                  onChangeText={(v) => setState((s) => ({ ...s, inviteExpiresInHours: Number(v) || 1 }))}
                  placeholder="1"
                />
                {/* B5 — the invite CEILING (web ≡ mobile). Same clamp, same locale keys, same
                    `touchedAxes` bookkeeping, so a kind switch respects an explicit choice here
                    exactly as it does on web. */}
                <Field
                  label={t('circle.invite.ceiling_label')}
                  value={String(state.inviteMaxRedemptions)}
                  onChangeText={(v) => setState((s) => markAxisTouched({
                    ...s,
                    inviteMaxRedemptions: Math.max(1, Math.min(INVITE_REDEMPTION_SYSTEM_CAP, Number(v) || 1)),
                  }, 'inviteMaxRedemptions'))}
                  placeholder="1"
                  hint={t('circle.invite.ceiling_hint')}
                />
                <RadioGroup
                  label={t('circle.wizard.create.storage')}
                  value={state.storagePolicy}
                  options={attachConsequences('storagePolicy', storageChoices(state), t)}
                  onChange={(v) => setState((s) => setStoragePolicy(s, v))}
                  consequenceLabel={t('common.consequences')}
                />
                {(state.storagePolicy === 'shared' || state.storagePolicy === 'hybrid') && (
                  <>
                    <Field
                      label={t('circle.wizard.create.pod_uri')}
                      hint={t('circle.wizard.create.pod_uri_hint')}
                      value={state.groupPodUri}
                      onChangeText={(v) => setState((s) => ({ ...s, groupPodUri: v }))}
                      placeholder="https://group.example/pod/"
                      monospace
                    />
                    {/* J-NP3, the CREATE half — web had this and mobile did not (found 2026-07-30).
                        Choosing a shared pod means its host can see the membership, and the fact belongs
                        next to the choice that causes it: a creator deciding here should not meet it
                        later in a settings screen, and they are deciding on behalf of everyone who
                        joins. The join side already says it; parity matters most for a disclosure. */}
                    <Text style={styles.podDisclosure} testID="create-pod-host-disclosure">
                      {t('circle.nearbyScreen.point_pod_host_sees')}
                    </Text>
                  </>
                )}
                {/* A preset is a starting point: every axis the circle's policy has is the person's to change here (web parity). */}
                <RadioGroup
                  label={t('circle.settings.llmTool')}
                  value={state.llmTool}
                  options={LLM_TOOL_CHOICES.map((o) => ({ id: o.id, label: t(o.labelKey) }))}
                  onChange={(v) => setState((s) => setLlmTool(s, v))}
                />
                <RadioGroup
                  label={t('circle.settings.agents')}
                  value={state.agents}
                  options={AGENTS_CHOICES.map((o) => ({ id: o.id, label: t(o.labelKey) }))}
                  onChange={(v) => setState((s) => setAgents(s, v))}
                />
                <Checkbox
                  label={t('circle.settings.consensus_label')}
                  checked={state.consensusRequired === true}
                  onToggle={() => setState((s) => setConsensus(s, s.consensusRequired !== true))}
                />
                <Text style={styles.podDisclosure}>{t('circle.settings.features')}</Text>
                {FEATURE_CHOICES.filter((f) => !(f.id === 'chat' && state.kind === 'neighbourhood')).map((f) => (
                  <Checkbox
                    key={f.id}
                    label={t(f.labelKey)}
                    checked={state.features?.[f.id] === true}
                    onToggle={() => setState((s) => setFeature(s, f.id, s.features?.[f.id] !== true))}
                  />
                ))}
              </Body>
            )}
            {state.step === REVIEW_STEP && (() => {
              const rules = buildRulesObjectFromState(state);
              return (
                <Body title={t('circle.wizard.create.step_review')} intro={t('circle.wizard.create.step_review_intro')}>
                  {/* what was chosen — the defaults included, so the review never shows an empty value (type, purpose, rules);
                      the rest only when the person opened "Geavanceerd" and so saw it */}
                  <ReviewList items={[
                    { label: t('circle.wizard.create.review_name'),        value: state.name },
                    { label: t('circle.wizard.create.review_kind'),        value: t(`circle.kind.${state.kind ?? 'other'}`) },
                    { label: t('circle.wizard.create.purpose'),            value: purposeOrDefault(state, t) },
                    { label: t('circle.wizard.create.review_persona'),
                      value: founderPersonaName(state, t) ?? t('circle.wizard.create.review_persona_minimal') },
                    ...(rules.tags         ? [{ label: t('circle.wizard.create.review_tags'),       value: rules.tags.join(', ') }] : []),
                    { label: t('circle.wizard.create.access'),      value: labelOf(ACCESS_POLICIES, state.accessPolicy) },
                    { label: t('circle.wizard.create.leave'),       value: labelOf(LEAVE_POLICIES,  state.leavePolicy)  },
                    { label: t('circle.wizard.create.review_conflict'),    value: labelOf(CONFLICT_POLICIES, state.conflictPolicy) },
                    { label: t('circle.wizard.create.reveal_label'),       value: t(revealPolicyLabelKey(state)) },
                    ...(state.advanced !== true ? [] : [
                    // 5.5a — surface each non-empty rules-doc field.
                    ...RULES_QUESTIONS.filter((q) => q.key !== 'purpose').flatMap((q) => {
                      const v = rules[q.key];
                      if (!v) return [];
                      const label = (typeof t === 'function')
                        ? t(`circle.rules.q.${q.key}`) : q.key;
                      return [{ label, value: v, pre: true }];
                    }),
                    // 5.5c — surface named offerings (axes inline). Read-accept
                    // the legacy `rules.skills` field on an un-migrated rules blob.
                    ...((rules.offerings ?? rules.skills ?? []).length > 0
                      ? [{ label: t('circle.wizard.create.review_offerings'),
                          value: (rules.offerings ?? rules.skills).map((s) => `${s.name} — ${s.openness}/${s.posture}/${s.status}/${s.radius}`).join('\n'),
                          pre: true }]
                      : []),
                    { label: t('circle.wizard.create.review_rotation'),value: labelOf(KEY_ROTATION_MODES, state.keyRotationMode) },
                    { label: t('circle.wizard.create.review_rotation_days'), value: String(state.rotationDays) },
                    { label: t('circle.wizard.create.review_expiry'),    value: String(state.inviteExpiresInHours) },
                    { label: t('circle.invite.ceiling_review'), value: String(state.inviteMaxRedemptions) },
                    { label: t('circle.wizard.create.review_storage'),     value: labelOf(STORAGE_POLICIES, state.storagePolicy) },
                    // every axis the person could change, read back before the create (web parity)
                    { label: t('circle.settings.llmTool'),    value: t(LLM_TOOL_CHOICES.find((o) => o.id === state.llmTool)?.labelKey ?? 'circle.settings.opt.off') },
                    { label: t('circle.settings.agents'),     value: t(AGENTS_CHOICES.find((o) => o.id === state.agents)?.labelKey ?? 'circle.settings.opt.admin-approval') },
                    { label: t('circle.settings.whoDecides'), value: t(`circle.settings.whoDecides_opt.${state.consensusRequired === true ? 'admin-quorum' : 'any-admin'}`) },
                    { label: t('circle.settings.features'),   value: FEATURE_CHOICES.filter((f) => state.features?.[f.id] === true).map((f) => t(f.labelKey)).join(', ') || '—' },
                    ...(state.groupPodUri  ? [{ label: t('circle.wizard.create.review_pod'), value: state.groupPodUri, monospace: true }] : []),
                    ]),
                  ]} />
                  <ErrorBanner message={state.submitError} />
                  <Submitting visible={state.submitting} label={t('circle.wizard.create.creating')} />
                </Body>
              );
            })()}
          </ScrollView>
          <Actions buttons={(() => {
            const nextLabel = t(nextStep === REVIEW_STEP ? 'circle.wizard.create.review_button' : 'common.next');
            if (state.step === 1) return [
              { label: t('common.cancel'), onPress: onClose, kind: 'secondary' },
              { label: nextLabel,          onPress: () => setStep(nextStep), kind: 'primary', disabled: !canAdvance1, testID: 'create-group-next' },
            ];
            // the steps between share Back/Next; the last is the review
            if (state.step !== REVIEW_STEP) return [
              { label: t('common.back'),   onPress: () => setStep(prevCreateStep(state)), kind: 'secondary' },
              { label: t('common.cancel'), onPress: onClose, kind: 'secondary' },
              { label: nextLabel,          onPress: () => setStep(nextStep), kind: 'primary', testID: 'create-group-next' },
            ];
            return [
              { label: t('common.back'),   onPress: () => setStep(prevCreateStep(state)), kind: 'secondary', disabled: state.submitting },
              { label: t('common.cancel'), onPress: onClose, kind: 'secondary', disabled: state.submitting },
              { label: t('circle.wizard.create.create_button'), onPress: onCreate, kind: 'primary', disabled: state.submitting, testID: 'create-group-create' },
            ];
          })()} />
        </Pressable>
      </Pressable>
    </Modal>
    </WizardTheme>
  );
}

/**
 * The sheet follows the host's theme the way the join wizard's does (one palette, `wizardPalette`): a
 * module-level light StyleSheet here painted the create sheet WHITE on a dark app (W26, 2026-08-29).
 * Absent theme ⇒ the previous light values.
 */
function sheetStyles(theme) {
  const p = wizardPalette(theme);
  return StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: p.card ?? '#fff', borderTopLeftRadius: 16, borderTopRightRadius: 16,
    maxHeight: '92%', minHeight: '60%',
  },
  scroll: { flexGrow: 1 },
  foldHead: { fontSize: 14, fontWeight: '600', color: p.inkStrong, marginTop: 14, marginBottom: 4 },
  // N3 — extra-roles section.
  roleHeading: { fontSize: 13, fontWeight: '700', color: p.inkStrong, marginTop: 14, marginBottom: 2 },
  roleHint:    { fontSize: 12, lineHeight: 17, color: p.inkSoft, marginBottom: 6 },
  roleDesc:    { fontSize: 12, lineHeight: 17, color: p.inkSoft, marginLeft: 28, marginBottom: 8 },
  // J-NP3 — the pod-host disclosure sits under the pod field. Same weight as the other hints: a
  // disclosure that shouts reads as a warning against a normal choice, and one that whispers is not a
  // disclosure. It matches `roleHint` deliberately.
  podDisclosure: { fontSize: 12, lineHeight: 17, color: p.inkSoft, marginTop: 6, marginBottom: 6 },
});
}
