/**
 * **Platform: RN**.  Mobile parity for
 * src/web/wizards/joinGroupWizard.js.
 *
 * 3-step flow:
 *   1. Rules — fetched from the invite or via pinboard.getGroupRules
 *   2. Privacy — acknowledge + mesh-consent toggle
 *   3. Who — one line naming who joins, and a fold for another name or more privacy
 *
 * Shares src/core/wizards/joinGroupState.js with web.
 */
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Modal, View, ScrollView, StyleSheet, Pressable, Text } from 'react-native';

import {
  initialState, decodeInvite, fetchGroupRules,
  handleSuggestions, joinAsLine, joinNeedsName, joinFoldStartsOpen, typeJoinName, joinAsNewPersona, addressHintKey,
  finalSubmit, joinSubmitLabelKey, loadPersonas, setPersona, isJoinDirty,
  prepareJoinIdentity, setLinkChoice,
  setJoinReveal, REVEAL_PRESETS,
  personaLabel,
  secondPersonaRefusal, submitErrorText,
} from '../../core/wizards/joinGroupState.js';
import { RULES_FIELDS } from '../../v2/circleRules.js';

import {
  Steps, Body, Field, Checkbox, HandleField, RadioGroup, Actions, ErrorBanner, Submitting, Fold, Hint, Lead, SmallButton,
  WizardTheme, wizardPalette,
} from './_kit.js';

export default function JoinGroupWizardModal({
  visible, args, callSkill, onClose, onDispatched, t, sendPeerRedeem,
  circles, circleAddressFor, signCircleLink,
  // which persona this device holds a circle as (`agent.profileIdOf`): the join warns before a second persona joins
  profileIdOf,
  // Injected by the shell — see `sheetStyles`. Absent ⇒ the previous light sheet.
  theme,
  // J-CP1 — the host's seam for connecting to the endpoint the invite names, before the redeem.
  dialEndpoint, activeEndpointUrl,
  // The host's post-join seam: register this device's per-circle address for the circle just joined and
  // bind the other members' addresses to their keys. Without it a new member sits on the roster at an
  // address their own device never registered, and is unreachable until the app is relaunched.
  onJoined,
}) {
  // Shadows the module-level fallback, so every `styles.x` below follows the host's theme with no other
  // edits. Recomputed only when the theme changes.
  const styles = useMemo(() => sheetStyles(theme), [theme]);
  const [state, setState] = useState(() => {
    const s = initialState();
    decodeInvite(args?.invite ?? args?.id ?? args, s);
    return s;
  });

  // Dismissing while there is something to lose asks first. Both accidental paths (the hardware back
  // button and a tap outside the sheet) went straight to onClose, so a half-filled join vanished with
  // no way back — the explicit Cancel button is left alone, since that one is the person saying so.
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  const requestClose = useCallback(() => {
    if (isJoinDirty(state)) { setConfirmingDiscard(true); return; }
    onClose?.();
  }, [state, onClose]);

  useEffect(() => {
    let active = true;
    if (state.inviteParseError || !state.invite) return;
    (async () => {
      const next = { ...state };
      await fetchGroupRules({ state: next, callSkill });
      // Property layer — populate the join-with-persona options for the step-3
      // picker. Failure is silent (empty → picker offers only "join minimally").
      next.personas = await loadPersonas({ callSkill });
      // #4 — load the existing-selves list for the "continue as an existing self" key choice.
      try { await prepareJoinIdentity({ state: next, callSkill, circles, profileIdOf }); } catch { /* safe defaults */ }
      if (active) setState(next);
    })();
    return () => { active = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setStep = useCallback((n) => setState((s) => ({ ...s, step: n })), []);

  const onJoin = useCallback(async () => {
    let next = { ...state, submitting: true, submitError: null };
    setState(next);
    const { result, state: after } = await finalSubmit({
      state: next, callSkill, sendPeerRedeem, circleAddressFor, signCircleLink, dialEndpoint, activeEndpointUrl,
      onJoined,
      // This modal renders a state SNAPSHOT, so without this the second (long) wait would keep
      // showing the first one's line until the whole submit returned.
      onStage: (stage) => setState((s) => ({ ...s, submitStage: stage })),
    });
    setState({ ...after });
    if (result && typeof onDispatched === 'function') {
      // `invite` = the DECODED invite alongside the redeem result, so the host can apply rule 1
      // (record the circle's pod/relay connection points from what the invite carried) — web's wizard
      // host reads its own decoded closure; the RN host gets it here. Additive to the reply shape.
      try { onDispatched({ ok: true, ...result, invite: state.invite }); } catch {}
    }
    if (result) onClose?.();
  }, [state, callSkill, onDispatched, onClose, sendPeerRedeem, onJoined]);

  if (state.inviteParseError) {
    return (
      // Same provider on the error path — a bad invite should not be the one screen that stays light.
      <WizardTheme theme={theme}>
      <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
        <Pressable style={styles.backdrop} onPress={onClose}>
          <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}
                     testID="join-group-wizard">
            <ScrollView style={styles.scroll}>
              <Body title={t('circle.join.wizard.invite_error')} intro={state.inviteParseError} />
            </ScrollView>
            <Actions buttons={[{ label: t('common.close'), onPress: onClose, kind: 'primary' }]} />
          </Pressable>
        </Pressable>
      </Modal>
      </WizardTheme>
    );
  }


  return (
    // The kit's primitives read their palette from here, so the sheet and its contents cannot disagree.
    <WizardTheme theme={theme}>
    <Modal visible={visible} animationType="slide" transparent onRequestClose={requestClose}>
      <Pressable style={styles.backdrop} onPress={requestClose}>
        <Pressable
          style={styles.sheet}
          onPress={(e) => e.stopPropagation()}
          testID="join-group-wizard"
        >
          {confirmingDiscard ? (
            <View testID="join-discard-confirm">
              <Body
                title={t('circle.join.wizard.discard_title')}
                intro={t('circle.join.wizard.discard_body')}
              />
              <Actions buttons={[
                { label: t('circle.join.wizard.discard_stay'), onPress: () => setConfirmingDiscard(false) },
                { label: t('circle.join.wizard.discard_leave'), onPress: () => { setConfirmingDiscard(false); onClose?.(); }, kind: 'primary' },
              ]} />
            </View>
          ) : (
          <>
          <Steps labels={[t('circle.join.wizard.steps.rules'), t('circle.join.wizard.steps.privacy'), t('circle.join.wizard.steps.handle')]} current={state.step} />
          <ScrollView style={styles.scroll}>
            {state.step === 1 && (
              <Body
                title={t('circle.join.wizard.rules.title', { circle: state.invite?.name || state.invite?.groupId || '' })}
                intro={t('circle.join.wizard.rules.intro')}
              >
                {/* NKN+pod circle (J-NP3) — the pod-host disclosure BEFORE redeeming, mirroring web:
                    the creator accepting it on the joiner's behalf is the pattern the disclosure model
                    exists to prevent. Absent on older / non-pod invites. */}
                {state.invite?.podBacked === true ? (
                  <>
                    <Text style={styles.loading}>{t('circle.nearbyScreen.point_pod_host_sees')}</Text>
                    <Text style={styles.loading}>{t('circle.nearbyScreen.join_pod_webid_to_admin')}</Text>
                  </>
                ) : null}
                {/* 5.5b — structured v2 doc when the invite carries it, with the
                    question/answer shape the create-wizard authored.  Older
                    invites (rulesText only) and the loading / error states fall
                    back to the legacy single-blob rendering. */}
                {state.rulesDoc ? (
                  <View style={styles.rulesBlock}>
                    {RULES_FIELDS.map((key) => {
                      const v = state.rulesDoc[key];
                      if (!v || !String(v).trim()) return null;
                      const label = (typeof t === 'function')
                        ? t(`circle.rules.q.${key}`) : key;
                      return (
                        <View key={key} style={{ marginBottom: 8 }}>
                          {/* the theme's ink: unstyled, it fell back to the platform's black on a dark box (walk, 2026-11) */}
                          <Text style={styles.rulesQ}>{label}</Text>
                          <Text style={styles.rulesText}>{v}</Text>
                        </View>
                      );
                    })}
                  </View>
                ) : state.rulesText ? (
                  <View style={styles.rulesBlock}>
                    <Text style={styles.rulesText}>{state.rulesText}</Text>
                  </View>
                ) : state.rulesError ? (
                  <ErrorBanner message={t('circle.join.wizard.rules.load_error', { error: state.rulesError })} />
                ) : (
                  <Text style={styles.loading}>{t('circle.join.wizard.rules.loading')}</Text>
                )}
                <Checkbox
                  label={t('circle.join.wizard.rules.accept')}
                  testID="join-rules-accept"
                  checked={state.rulesAccepted}
                  onToggle={(v) => setState((s) => ({ ...s, rulesAccepted: v }))}
                />
              </Body>
            )}
            {state.step === 2 && (
              <Body title={t('circle.join.wizard.privacy.title')} intro={t('circle.join.wizard.privacy.notice')}>
                <Checkbox
                  label={t('circle.join.wizard.privacy.accept')}
                  testID="join-privacy-accept"
                  checked={state.privacyAccepted}
                  onToggle={(v) => setState((s) => ({ ...s, privacyAccepted: v }))}
                />
                <Checkbox
                  label={t('circle.join.wizard.privacy.mesh')}
                  checked={state.shareAddress}
                  onToggle={(v) => setState((s) => ({ ...s, shareAddress: v }))}
                />
              </Body>
            )}
            {state.step === 3 && (
              <Body title={t('circle.join.wizard.handle.title')}>
                {/* THE ONE LINE: who joins, under which name. Everything else waits in the fold (joinGroupState.js). */}
                <Lead testID="join-as-line">{joinAsLine(state, t)}</Lead>
                <Fold
                  label={t('circle.join.wizard.join_as.fold')}
                  open={state.foldOpen === true || joinFoldStartsOpen(state)}
                  onToggle={(open) => setState((s) => ({ ...s, foldOpen: open }))}
                  testID="join-fold"
                >
                  {/* Another name in this circle: an optional mask. Empty = the persona's name. */}
                  <HandleField
                    t={t}
                    value={state.handle}
                    onChange={(v) => setState((s) => typeJoinName({ ...s }, v))}
                    suggestions={handleSuggestions(state.priorHandles ?? [])}
                    hint={t('circle.join.wizard.handle.intro')}
                  />
                  {/* The persona you join as: its name is the name, and only what it shares in this circle is shared. */}
                  {Array.isArray(state.personas) && state.personas.length ? (
                    <RadioGroup
                      label={t('circle.join.wizard.persona.label')}
                      value={state.persona ?? ''}
                      onChange={(id) => setState((s) => setPersona({ ...s }, id))}
                      options={[
                        { id: '', label: t('circle.join.wizard.persona.minimal') },
                        ...state.personas.map((p) => ({ id: p.id, label: personaLabel(p, t) })),
                      ]}
                    />
                  ) : null}
                  {Array.isArray(state.personas) && state.personas.length ? <Hint>{t('circle.join.wizard.persona.hint')}</Hint> : null}
                  {/* ONE SELF PER CIRCLE ON A DEVICE — this device is already in the circle as another of the person's personas */}
                  {(() => {
                    const second = secondPersonaRefusal(state);
                    if (!second) return null;
                    const held = (state.personas ?? []).find((p) => p.id === second.personaId) ?? { id: second.personaId };
                    return <ErrorBanner message={t('circle.join.wizard.persona.already_in', { persona: personaLabel(held, t) })} />;
                  })()}
                  {/* The address. A new one is the default, and the sentence under it says honestly what it hides: the
                      link from the relay, not from members who are in both circles. Another circle's address is
                      offered only when there is one. */}
                  {Array.isArray(state.existingSelves) && state.existingSelves.length ? (
                    <RadioGroup
                      label={t('circle.join.wizard.link.label')}
                      value={state.linkChoice || 'fresh'}
                      onChange={(cid) => setState((s) => setLinkChoice({ ...s }, cid))}
                      options={[
                        { id: 'fresh', label: t('circle.join.wizard.link.fresh') },
                        ...state.existingSelves.map((self) => ({
                          id: self.circleId,
                          label: t('circle.join.wizard.link.same_person', { name: self.name }),
                        })),
                      ]}
                    />
                  ) : null}
                  <Hint>{t(addressHintKey(state))}</Hint>
                  {/* The real separation: a new persona, a different person to everyone, members included. */}
                  <Hint>{t('circle.join.wizard.new_persona.hint')}</Hint>
                  {state.newPersonaOpen ? (
                    <>
                      <Field
                        label={t('circle.join.wizard.new_persona.label')}
                        value={state.newPersonaName ?? ''}
                        onChangeText={(v) => setState((s) => ({ ...s, newPersonaName: v }))}
                        testID="join-new-persona-name"
                      />
                      <SmallButton
                        label={t('circle.join.wizard.new_persona.make')}
                        testID="join-new-persona-make"
                        onPress={async () => {
                          const next = { ...state };
                          const r = await joinAsNewPersona({ state: next, callSkill, name: state.newPersonaName });
                          setState((s) => (r.ok
                            ? { ...s, personas: next.personas, persona: next.persona, handle: next.handle, newPersonaOpen: false, newPersonaName: '' }
                            : s));
                        }}
                      />
                    </>
                  ) : (
                    <SmallButton
                      label={t('circle.join.wizard.new_persona.button')}
                      testID="join-new-persona"
                      onPress={() => setState((s) => ({ ...s, newPersonaOpen: true, foldOpen: true }))}
                    />
                  )}
                  {/* Reveal level (§1.6) — how much of your persona this circle sees. You pick it
                      (default = your resolved usual level, else the fallback). */}
                  <RadioGroup
                    label={t('circle.join.wizard.reveal.label')}
                    value={state.revealPreset || 'profile'}
                    onChange={(lvl) => setState((s) => setJoinReveal({ ...s }, lvl))}
                    options={REVEAL_PRESETS.map((lvl) => ({ id: lvl, label: t(`circle.reveal.preset.${lvl}`) }))}
                  />
                </Fold>
                <Submitting visible={state.submitting} label={t(joinSubmitLabelKey(state))} />
              </Body>
            )}
          </ScrollView>
          {/* A typed failure carries a locale KEY; an untyped one a raw substrate string (both words, J-NP2). Painted
              HERE, beside the buttons and outside the scroll: at the foot of the step's body, under the persona and
              reveal choices, a join that got no answer went back to its Join button with no word seen (2026-12-21). */}
          {state.step === 3 ? <ErrorBanner message={submitErrorText(state, t)} /> : null}
          <Actions buttons={(() => {
            if (state.step === 1) return [
              { label: t('circle.join.wizard.cancel'), onPress: onClose, kind: 'secondary' },
              { label: t('circle.join.wizard.next'),   onPress: () => setStep(2), kind: 'primary', testID: 'join-next',
                disabled: !state.rulesAccepted || !state.rulesText },
            ];
            if (state.step === 2) return [
              { label: t('circle.join.wizard.back'),   onPress: () => setStep(1), kind: 'secondary' },
              { label: t('circle.join.wizard.cancel'), onPress: onClose, kind: 'secondary' },
              { label: t('circle.join.wizard.next'),   onPress: () => setStep(3), kind: 'primary', testID: 'join-next',
                disabled: !state.privacyAccepted },
            ];
            return [
              { label: t('circle.join.wizard.back'),   onPress: () => setStep(2), kind: 'secondary', disabled: state.submitting },
              { label: t('circle.join.wizard.cancel'), onPress: onClose, kind: 'secondary', disabled: state.submitting },
              { label: t('circle.join.wizard.join'),   onPress: onJoin, kind: 'primary', testID: 'join-submit',
                disabled: joinNeedsName(state) || state.submitting },
            ];
          })()} />
          </>
          )}
        </Pressable>
      </Pressable>
    </Modal>
    </WizardTheme>
  );
}

/**
 * The sheet's colours, from the host's theme.
 *
 * These were hardcoded light (`#fff` on a dark app), so the join flow — the first surface a new person
 * ever sees — arrived as a white sheet in a dark room (found walking S3, 2026-07-30). The theme lives in
 * the shell, and this module is in the SHARED rn tree, so it is injected rather than imported: reaching
 * up into `basis-mobile` from here would invert the dependency the layering rule exists to protect.
 *
 * Absent theme ⇒ the previous light values, so a host that does not pass one is unchanged.
 */
function sheetStyles(theme) {
  // The same palette the kit uses — theming the container from one source and its contents from another is
  // how the sheet ended up dark with dark text on it (2026-07-30).
  const p = wizardPalette(theme);
  const c = { card: p.card, ink: p.ink, inkSoft: p.inkSoft, consentBg: p.quote };
  return StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
    sheet: {
      backgroundColor: c.card ?? '#fff', borderTopLeftRadius: 16, borderTopRightRadius: 16,
      maxHeight: '88%', minHeight: '60%',
    },
    scroll: { flexGrow: 1 },
    rulesBlock: { padding: 10, backgroundColor: c.consentBg ?? c.card ?? '#f7f7f7', borderRadius: 8 },
    rulesText: { fontSize: 13, color: c.ink ?? '#222', lineHeight: 18 },
    rulesQ: { fontWeight: '600', marginBottom: 2, color: c.ink ?? '#222' },
    loading: { fontSize: 13, color: c.inkSoft ?? '#666', fontStyle: 'italic' },
    subLabel: { fontSize: 12, color: c.inkSoft ?? '#555', fontWeight: '600', marginTop: 8 },
  });
}

/** The unthemed fallback, so module-level references keep working. */
const styles = sheetStyles(null);
