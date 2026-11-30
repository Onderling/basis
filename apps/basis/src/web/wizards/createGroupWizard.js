/**
 * **Platform: web** (DOM-dependent). RN parallel pending.
 *
 * basis — C1 create-group wizard (2026-05-24).
 *
 * 5-step wizard surfacing pinboard.createGroupV2 — substantially richer
 * than C2 (join-group): 14 distinct configuration questions across
 * identity, governance, rules, and technical settings.  Lands the
 * circle + mints the first membership code (shown ONCE per pinboard's
 * design — the user must copy it or it's lost).
 *
 * Substrate skill: pinboard.createGroupV2
 * Returns: { groupId, code, expiresAt, ... } — the code is the
 * one-time-shown membership code for early members.
 *
 * Open via: /create-group  (no slash args needed; wizard collects
 * everything).  Custom renderer in main.js's WIZARD_RENDERERS map.
 */

// Policy catalogues + state helpers moved to
// ../../core/wizards/createGroupState.js so basis
// mobile's RN wizard can reuse them.
import {
  ACCESS_POLICIES, LEAVE_POLICIES, CONFLICT_POLICIES,
  STORAGE_POLICIES, storageChoices, KEY_ROTATION_MODES,
  LLM_TOOL_CHOICES, AGENTS_CHOICES, FEATURE_CHOICES, setLlmTool, setAgents, setConsensus, setFeature,
  REVIEW_STEP, nextCreateStep, prevCreateStep, createStepDots, setAdvanced, withCreateDefaults, purposeOrDefault,
  REVEAL_POLICIES, setRevealPolicy, revealPolicyLabelKey,
  initialState, slugify, isValidSlug, labelOf,
  buildRulesObjectFromState, finalSubmit,
  newOfferingRow, OFFERING_AXES,
  // N1+E8 — kind picker + neighbourhood size/chat advice + policy patch.
  CREATE_KIND_CHOICES, chooseKind, setSize, setChatEnabled, chatAdvice, policyPatchFromState,
  // N3 — extra role templates (admin opt-in).
  ROLE_TEMPLATE_IDS, toggleRole,
  setStoragePolicy,
  // The persona the circle is founded as — the list, and the choice kept honest against it.
  loadPersonas, withPersonas, founderPersonaName, personaLabel, loadFounderHandle, founderHandleSuggestionsFor, identityComplete,
  // The circle's id comes from its founder — one helper, both wizards and the quick create.
  resolveFounderKey, newFounderCircleId,
} from '../../core/wizards/createGroupState.js';
import { ROLE_TEMPLATES } from '../../v2/roleTemplates.js';
// B5 — the ceiling field. `markAxisTouched` so an explicit choice survives a kind switch (the same
// rule every other axis follows); the system cap comes from the module that ENFORCES it, so the
// wizard cannot offer a number the substrate would silently clamp.
import { markAxisTouched } from '../../v2/circleTemplates.js';
import { INVITE_REDEMPTION_SYSTEM_CAP } from '@onderling-app/pinboard/lib/inviteCeiling';
import { RULES_QUESTIONS } from '../../v2/circleRules.js';
import { localCirclePolicyStore } from '../../v2/circlePolicyStore.js';
import { consequenceKeyFor } from '../../v2/optionConsequences.js';
import { t } from '../../localisation.js';
import { mkHandleField } from './_wizardKit.js';   // the one handle field the join and create wizards share

/**
 * N1+E8 — persist the wizard's chosen policy axes (features incl. the
 * neighbourhood chat-off default, reveal/pod/llm/agents/consensus) onto the new
 * circle's policy, so the launcher's CONVERSATION gating honours
 * them.  Shares the launcher's localStorage key (`basis.circlePolicy.<id>`).
 * Only writes axes a template actually filled.  Best-effort.
 */
async function persistCreatedCirclePolicy(groupId, state) {
  if (!groupId || !state) return;
  const patch = policyPatchFromState(state);
  if (Object.keys(patch).length === 0) return;
  try {
    const store = localCirclePolicyStore();   // sealed at rest, as the app's own store
    await store.update(groupId, patch);
  } catch { /* policy write is best-effort; creation already succeeded */ }
}

/**
 * Wizard renderer for /create-group.
 *
 * @param {object}   opts
 * @param {HTMLElement} opts.container
 * @param {Document}    opts.doc
 * @param {object}      opts.args
 * @param {Function}    opts.callSkill
 * @param {Function}    opts.onClose
 * @param {Function}    [opts.onDispatched]
 */

export function renderCreateGroupWizard(opts) {
  const { container, doc, callSkill, onClose, onDispatched, getMyPeerAddr, shareFounderRelease, podConnected } = opts;

  const state = initialState();
  // what the host knows: no connected pod → the radio offers only a normal circle, and the create makes one
  if (typeof podConnected === 'boolean') state.podConnected = podConnected;

  // The circle's identity, derived ONCE at mount from the founder — never from the name, and never
  // from what a person types. See the note where the id field used to be. Derived here rather than in
  // the name field because it must not change with every keystroke, and because this is the one scope
  // that holds the founder's identity.
  //
  // The "Next" button is gated on a valid id, so the wizard simply waits if the identity is a moment
  // late — which is honest: a circle with no derivable founder should not be created at all.
  (async () => {
    if (state.groupId) return;
    const key = await resolveFounderKey({ getMyPeerAddr, callSkill });
    if (!key || state.groupId) return;      // no founder → no id → the wizard cannot advance
    state.groupId = newFounderCircleId(key);
    rerender();
  })();

  // Which persona founds the circle: the join wizard's list, read once at mount. Until it lands the picker is
  // not painted and the default stays chosen — the same value the picker would show preselected.
  // Does the founder need a handle? Read once at mount, like the personas.
  loadFounderHandle({ callSkill }).then((r) => {
    Object.assign(state, r);
    if (r.needsHandle && state.step === 1 && !state.successResult) rerender();
  }).catch(() => {});
  loadPersonas({ callSkill }).then((personas) => {
    Object.assign(state, withPersonas(state, personas));
    if (state.step === 1 && !state.successResult) rerender();
  }).catch(() => {});

  rerender();

  function rerender() {
    container.innerHTML = '';
    if (state.successResult) {
      renderSuccessStep(container, doc, state, onClose);
      return;
    }
    renderStepHeader(container, doc, state);
    if (state.step === 1) renderIdentityStep(container, doc, state, advance, onClose, rerender);
    if (state.step === 2) renderGovernanceStep(container, doc, state, advance, back, onClose, rerender);
    if (state.step === 3) renderRulesStep(container, doc, state, advance, back, onClose, rerender);
    if (state.step === 4) renderOfferingsStep(container, doc, state, advance, back, onClose, rerender);
    if (state.step === 5) renderTechStep(container, doc, state, advance, back, onClose, rerender);
    if (state.step === REVIEW_STEP) renderReviewStep(container, doc, state, back, onClose, rerender, async () => {
      // what the short path did not ask is filled in now, so the circle and its invite carry it (never an empty purpose)
      Object.assign(state, withCreateDefaults(state, t));
      rerender(); // show submitting state
      const { result } = await finalSubmit({ state, callSkill, shareRelease: shareFounderRelease });
      if (result) {
        // Stamp the current peer address on the success payload so the
        // invite URL we render carries the admin's peer-redeem target.
        // null / unavailable transport just means joiners can't fall
        // back to the peer path (they still get local + pod paths).
        result.adminPeerAddr = (typeof getMyPeerAddr === 'function') ? (getMyPeerAddr() ?? null) : null;
        // 2026-05-24 — also embed the rules in the invite URL so the
        // joiner's wizard step 1 can show them directly (their local
        // substrate has no group-rules item until after they join).
        result.rules = buildRulesObjectFromState(state);
        // N1+E8 — write the chosen policy (incl. neighbourhood chat-off) so the
        // new circle opens with the right surfaces.
        await persistCreatedCirclePolicy(result.groupId, state);
        state.successResult = result;
        if (typeof onDispatched === 'function') {
          try { onDispatched({ ok: true, message: `✓ Circle "${result.groupId}" created.`, ...result }); } catch { /* swallow */ }
        }
      }
      rerender();
    });
  }
  // the path through the steps is the shared one: name → review, or every step with "Geavanceerd" open
  function advance() { const n = nextCreateStep(state); if (n !== state.step) { state.step = n; rerender(); } }
  function back()    { const p = prevCreateStep(state); if (p !== state.step) { state.step = p; rerender(); } }
}

/* ─── step renderers ───────────────────────────────────────── */

function renderStepHeader(container, doc, state) {
  const header = doc.createElement('div');
  header.className = 'cc-wizard-steps';
  // The shared path decides the dots — one per step this creation walks, the same list on both shells.
  for (const { step: n, labelKey } of createStepDots(state)) {
    const dot = doc.createElement('span');
    dot.className = `cc-wizard-step ${n === state.step ? 'cc-wizard-step-active' : ''} ${n < state.step ? 'cc-wizard-step-done' : ''}`;
    dot.textContent = t(labelKey);
    header.appendChild(dot);
  }
  container.appendChild(header);
}

function renderIdentityStep(container, doc, state, onNext, onCancel, rerender) {
  const wrap = makeBody(doc, t('circle.wizard.create.step_identity'), t('circle.wizard.create.step_identity_intro'));

  // The name input updates the auto-derived groupId field WITHOUT
  // rerendering the panel (which would lose focus).  We grab a
  // direct reference to the groupId input after it's appended +
  // mutate its .value on each keystroke.
  const refreshNextBtn = () => refreshActionsLocal(container, () => identityComplete(state));

  // THE ID IS NOT A FIELD ANY MORE — and it is not derived from the name.
  //
  // It used to be `slugify(name)`, pre-filled into a required t('circle.wizard.create.review_id') input. Two people who both
  // called their circle "Proeftuin" — or "buurt", or "thuis" — therefore both held `proeftuin`, and a
  // device that learned of both MERGED them: one roster, two unrelated groups of people. Frits and I
  // walked into exactly that twenty minutes into the first session with a person on the real UI
  // (2026-08-27).
  //
  // It is a security shape, not untidiness: membership is meant to have one door — being admitted — and
  // a name-derived id adds a second, since names are public and often obvious. Deriving the id from the
  // FOUNDER makes the collision unrepresentable rather than detectable, and asking a person to choose an
  // identifier was always the wrong question: they are naming a circle, not addressing one.
  //
  // Derived once, on first sight of a name, and kept: re-deriving per keystroke would hand the same
  // circle a new identity with every letter typed.
  appendField(wrap, doc, t('circle.wizard.create.name'), 'name',
    state.name, (v) => {
      state.name = v;
      // The id is derived once, at mount, from the founder (above); typing never makes one. Until the founder
      // is known the Next button stays off — this used to call a `founderKey()` that was never defined.
      refreshNextBtn();
    },
    { placeholder: t('circle.wizard.create.name_placeholder') });

  // The founder's handle, asked only when their profile has none — the join wizard's field (a founder without one
  // reached every member as `peer-xxxxxx`).
  if (state.needsHandle) {
    mkHandleField(wrap, doc, {
      t, value: state.handle, suggestions: founderHandleSuggestionsFor(state),
      // Under the circle's own name, "Name" read twice: here it is the person's own name, which every circle sees
      // (setMyHandle sets the profile), so the hint is the Today name card's sentence.
      label: t('circle.wizard.create.your_name'), hint: t('circle.vandaag.onboarding_handle_hint'),
      onInput: (v) => { state.handle = v; refreshNextBtn(); },
      onPick: (v) => { state.handle = v; rerender(); },
    });
  }

  // THE KIND AND THE PURPOSE, asked here and never assumed: the kind's template fills what the circle can do; its
  // sentence goes into the purpose field as a suggestion the person sees and can change ("other": none). A
  // neighbourhood also asks its size, with the chat advice (noticeboard-first, open chat off by default).
  appendRadioField(wrap, doc, t('circle.kindPicker'), state.kind ?? null,
    CREATE_KIND_CHOICES.map((k) => ({ id: k, label: t(`circle.kind.${k}`) })),
    (k) => { Object.assign(state, chooseKind(state, k, t)); rerender(); },
    { consequenceGroup: 'kind' });
  if (state.kind === 'neighbourhood') {
    appendRadioField(wrap, doc, t('circle.size.label'), state.size ?? null,
      [{ id: 'small', label: t('circle.size.small') },
       { id: 'large', label: t('circle.size.large') }],
      (sz) => { Object.assign(state, setSize(state, sz)); rerender(); },
      { consequenceGroup: 'size' });
    appendChatAdvice(wrap, doc, state, rerender);
  }
  appendField(wrap, doc, t('circle.wizard.create.purpose'), 'purpose',
    state.purpose, (v) => { state.purpose = v; },
    { placeholder: t('circle.wizard.create.purpose_placeholder') });

  // EVERYTHING ELSE behind one fold: who founds it, who sees whose name, its tags — and, opened, the further
  // steps (members, rules, offerings, technical). Closed, the defaults stand and Next goes to the review.
  const fold = doc.createElement('details');
  fold.className = 'cc-wizard-advanced';
  fold.dataset.role = 'advanced';
  fold.open = state.advanced === true;
  const summary = doc.createElement('summary');
  summary.textContent = t('circle.wizard.create.advanced');
  fold.appendChild(summary);
  fold.addEventListener('toggle', () => {
    if (fold.open === (state.advanced === true)) return;
    Object.assign(state, setAdvanced(state, fold.open));
    rerender();
  });
  const hint = doc.createElement('p');
  hint.className = 'cc-wizard-hint';
  hint.textContent = t('circle.wizard.create.advanced_hint');
  fold.appendChild(hint);

  // who sees whose name: per pair unless chosen here — never widened by the kind
  appendRadioField(fold, doc, t('circle.wizard.create.reveal_label'), state.revealPolicy,
    REVEAL_POLICIES.map((p) => ({ id: p.id, label: t(p.labelKey) })),
    (v) => { Object.assign(state, setRevealPolicy(state, v)); rerender(); },
    { consequenceGroup: 'revealPolicy' });

  appendFounderPersona(fold, doc, state);

  appendField(fold, doc, t('circle.wizard.create.tags'), 'tags',
    state.tags, (v) => { state.tags = v; },
    { placeholder: t('circle.wizard.create.tags_placeholder') });
  wrap.appendChild(fold);

  container.appendChild(wrap);
  renderActions(container, doc, [
    { label: t('common.cancel'), onClick: onCancel, kind: 'secondary' },
    { label: t('common.next'), onClick: onNext, kind: 'primary',
      disabled: !identityComplete(state),
      validate: 'identityOk' },
  ]);
}

// Which persona founds the circle (Frits 2026-09-24). Painted only once the list has loaded, so a person never
// sees an empty select; the default is preselected. Changing it does not rerender — the name field keeps focus.
function appendFounderPersona(wrap, doc, state) {
  if (!Array.isArray(state.personas) || state.personas.length === 0) return;
  const pWrap = doc.createElement('div');
  pWrap.className = 'cc-wizard-persona';
  const pLabel = doc.createElement('div');
  pLabel.className = 'cc-wizard-field-label';
  pLabel.textContent = t('circle.wizard.create.persona.label');
  pWrap.appendChild(pLabel);
  const select = doc.createElement('select');
  select.className = 'cc-wizard-persona-select';
  select.setAttribute('data-testid', 'create-founder-persona');
  const none = doc.createElement('option');
  none.value = '';
  none.textContent = t('circle.wizard.create.persona.minimal');
  select.appendChild(none);
  for (const p of state.personas) {
    const opt = doc.createElement('option');
    opt.value = p.id;
    opt.textContent = personaLabel(p, t);
    select.appendChild(opt);
  }
  select.value = state.persona ?? '';
  select.addEventListener('change', () => { state.persona = select.value || null; });
  pWrap.appendChild(select);
  const pHint = doc.createElement('div');
  pHint.className = 'cc-wizard-field-hint';
  pHint.textContent = t('circle.wizard.create.persona.hint');
  pWrap.appendChild(pHint);
  wrap.appendChild(pWrap);
}

// Local refresh-helper for C1 — the wizardKit's refreshActions uses
// a predicates map; here we just refresh the single primary button.
function refreshActionsLocal(container, ok) {
  const btn = container.querySelector('button[data-cc-validate]');
  if (btn) btn.disabled = !ok();
}

function renderGovernanceStep(container, doc, state, onNext, onBack, onCancel, rerender) {
  const wrap = makeBody(doc, t('circle.wizard.create.step_members'), t('circle.wizard.create.step_members_intro'));

  appendRadioField(wrap, doc, t('circle.wizard.create.access'), state.accessPolicy, ACCESS_POLICIES,
    (v) => { state.accessPolicy = v; rerender(); }, { consequenceGroup: 'accessPolicy' });
  appendRadioField(wrap, doc, t('circle.wizard.create.leave'), state.leavePolicy, LEAVE_POLICIES,
    (v) => { state.leavePolicy = v; rerender(); }, { consequenceGroup: 'leavePolicy' });

  appendField(wrap, doc, t('circle.wizard.create.invite_expiry'), 'inviteExpiresInHours',
    String(state.inviteExpiresInHours),
    (v) => {
      const n = parseInt(v, 10);
      state.inviteExpiresInHours = Number.isFinite(n)
        ? Math.max(1, Math.min(8760, n)) : 1;
    },
    { type: 'number',
      hint: t('circle.wizard.create.invite_expiry_hint') });

  // B5 — the invite CEILING, next to the invite expiry because they answer the same worry from two
  // sides: how long a leaked code lives, and how many people it can let in while it does.
  appendField(wrap, doc, t('circle.invite.ceiling_label'), 'inviteMaxRedemptions',
    String(state.inviteMaxRedemptions),
    (v) => {
      const n = parseInt(v, 10);
      state.inviteMaxRedemptions = Number.isFinite(n)
        ? Math.max(1, Math.min(INVITE_REDEMPTION_SYSTEM_CAP, n)) : 1;
      markAxisTouched(state, 'inviteMaxRedemptions');
    },
    { type: 'number', hint: t('circle.invite.ceiling_hint') });

  // N3 — extra role templates (admin opt-in).
  appendRoleChecklist(wrap, doc, state, rerender);

  container.appendChild(wrap);
  renderActions(container, doc, [
    { label: t('common.back'),  onClick: onBack,   kind: 'secondary' },
    { label: t('common.cancel'),  onClick: onCancel, kind: 'secondary' },
    { label: t('common.next'),  onClick: onNext,   kind: 'primary' },
  ]);
}

function renderRulesStep(container, doc, state, onNext, onBack, onCancel, rerender) {
  const wrap = makeBody(doc, t('circle.wizard.create.step_rules'), t('circle.wizard.create.step_rules_intro'));

  // 5.5a — render the v2 structured rules doc.  Step 1 already captured
  // `purpose` (the one-liner), so we skip that question here; the rules
  // step asks the other five (admins / agreements / conflict / admission /
  // leaving).  Question text is already in the locale file under
  // `circle.rules.q.<key>.text`.
  for (const q of RULES_QUESTIONS) {
    if (q.key === 'purpose') continue;
    const label = doc.createElement('div');
    label.className = 'cc-wizard-field-label';
    label.textContent = q.required
      ? `${t(`circle.rules.q.${q.key}`)} *`
      : t(`circle.rules.q.${q.key}`);
    wrap.appendChild(label);
    const ta = doc.createElement('textarea');
    ta.className = 'cc-wizard-textarea';
    ta.rows = 3;
    ta.value = state.rulesDoc[q.key] ?? '';
    ta.addEventListener('input', () => { state.rulesDoc[q.key] = ta.value; });
    wrap.appendChild(ta);
  }

  appendRadioField(wrap, doc, t('circle.wizard.create.conflict'), state.conflictPolicy, CONFLICT_POLICIES,
    (v) => { state.conflictPolicy = v; rerender(); }, { consequenceGroup: 'conflictPolicy' });

  container.appendChild(wrap);
  renderActions(container, doc, [
    { label: t('common.back'),  onClick: onBack,   kind: 'secondary' },
    { label: t('common.cancel'),  onClick: onCancel, kind: 'secondary' },
    { label: t('common.next'),  onClick: onNext,   kind: 'primary' },
  ]);
}

// 5.5c — Offerings step: list `{name, openness, posture, status, radius}`
// rows.  Each row's four axes are radio groups over `OFFERING_AXES`.
// Unnamed rows are dropped at submit (see buildRulesObjectFromState).
function renderOfferingsStep(container, doc, state, onNext, onBack, onCancel, rerender) {
  const wrap = makeBody(doc, t('circle.wizard.create.step_offerings'), t('circle.wizard.create.step_offerings_intro'));

  state.offerings.forEach((row, i) => {
    const card = doc.createElement('div');
    card.className = 'cc-wizard-offering-row';
    card.style.cssText = 'border:1px solid var(--cc-line,#d8d1bc);border-radius:6px;padding:10px;margin-bottom:10px';

    appendField(card, doc, t('circle.wizard.create.offering_name'), `offering-${i}-name`,
      row.name, (v) => { row.name = v; }, { placeholder: t('circle.wizard.create.offering_placeholder') });

    for (const axis of Object.keys(OFFERING_AXES)) {
      const opts = OFFERING_AXES[axis].map((id) => ({ id, label: id }));
      appendRadioField(card, doc, axis, row[axis], opts,
        (v) => { row[axis] = v; rerender(); }, { consequenceGroup: axis });
    }

    const del = doc.createElement('button');
    del.type = 'button';
    del.className = 'cc-wizard-cta-secondary';
    del.textContent = t('circle.wizard.create.offering_remove');
    del.addEventListener('click', () => {
      state.offerings.splice(i, 1);
      rerender();
    });
    card.appendChild(del);
    wrap.appendChild(card);
  });

  const add = doc.createElement('button');
  add.type = 'button';
  add.className = 'cc-wizard-cta-secondary';
  add.textContent = t('circle.wizard.create.offering_add');
  add.addEventListener('click', () => {
    state.offerings.push(newOfferingRow());
    rerender();
  });
  wrap.appendChild(add);

  container.appendChild(wrap);
  renderActions(container, doc, [
    { label: t('common.back'),  onClick: onBack,   kind: 'secondary' },
    { label: t('common.cancel'),  onClick: onCancel, kind: 'secondary' },
    { label: t('common.next'),  onClick: onNext,   kind: 'primary' },
  ]);
}

function renderTechStep(container, doc, state, onNext, onBack, onCancel, rerender) {
  const wrap = makeBody(doc, t('circle.wizard.create.step_tech'), t('circle.wizard.create.step_tech_intro'));
  // A pod storage choice needs the pod's address before the review. The field writes state without a re-render (a
  // re-render would take the cursor out of it), so the review button is refreshed from the field instead — drawn once,
  // it stayed disabled after an address was typed.
  const needsUri = () => state.storagePolicy === 'shared' || state.storagePolicy === 'hybrid';
  const uriOk    = () => !needsUri() || /^https?:\/\//.test(String(state.groupPodUri ?? '').trim());

  appendRadioField(wrap, doc, t('circle.wizard.create.storage'), state.storagePolicy, storageChoices(state),
    (v) => { Object.assign(state, setStoragePolicy(state, v)); rerender(); }, { consequenceGroup: 'storagePolicy' });

  // Conditional pod URI field for centralised/hybrid.
  if (state.storagePolicy === 'shared' || state.storagePolicy === 'hybrid') {
    appendField(wrap, doc, t('circle.wizard.create.pod_uri'), 'groupPodUri',
      state.groupPodUri, (v) => { state.groupPodUri = v; refreshActionsLocal(container, uriOk); },
      { placeholder: 'https://group-pod.example/onderling/circle/',
        hint: t('circle.wizard.create.pod_uri_hint'), monospace: true });
    // NKN+pod circle (J-NP3) — the CREATE half of the disclosure shown at both ends: choosing a shared
    // pod means its host can see the membership. Said here, next to the choice that causes it, so the
    // creator decides with the fact in view rather than discovering it in a settings screen later.
    const podSees = doc.createElement('p');
    podSees.className = 'cc-wizard-pod-disclosure';
    podSees.textContent = t('circle.nearbyScreen.point_pod_host_sees');
    wrap.appendChild(podSees);
  }

  // A preset is a starting point: every axis the circle's policy has is the person's to change here.
  appendRadioField(wrap, doc, t('circle.settings.llmTool'), state.llmTool,
    LLM_TOOL_CHOICES.map((o) => ({ id: o.id, label: t(o.labelKey) })),
    (v) => { Object.assign(state, setLlmTool(state, v)); rerender(); });
  appendRadioField(wrap, doc, t('circle.settings.agents'), state.agents,
    AGENTS_CHOICES.map((o) => ({ id: o.id, label: t(o.labelKey) })),
    (v) => { Object.assign(state, setAgents(state, v)); rerender(); });
  const consRow = doc.createElement('label');
  consRow.className = 'cc-wizard-toggle';
  const consCb = doc.createElement('input');
  consCb.type = 'checkbox';   // sets: form — whether the new circle's policy changes need the admins' agreement
  consCb.checked = state.consensusRequired === true;
  consCb.addEventListener('change', () => { Object.assign(state, setConsensus(state, consCb.checked)); rerender(); });
  consRow.appendChild(consCb);
  consRow.appendChild(doc.createTextNode(' ' + t('circle.settings.consensus_label')));
  wrap.appendChild(consRow);
  const feats = doc.createElement('fieldset');
  feats.className = 'cc-wizard-radio-group';
  const featsLegend = doc.createElement('legend');
  featsLegend.className = 'cc-wizard-field-label';
  featsLegend.textContent = t('circle.settings.features');
  feats.appendChild(featsLegend);
  // chat has its own switch (with its advice) on a neighbourhood's first step; one switch per fact
  for (const f of FEATURE_CHOICES.filter((o) => !(o.id === 'chat' && state.kind === 'neighbourhood'))) {
    const row = doc.createElement('label');
    row.className = 'cc-wizard-toggle';
    row.dataset.feature = f.id;
    const cb = doc.createElement('input');
    cb.type = 'checkbox';   // sets: form — one feature of the new circle
    cb.checked = state.features?.[f.id] === true;
    cb.addEventListener('change', () => { Object.assign(state, setFeature(state, f.id, cb.checked)); rerender(); });
    row.appendChild(cb);
    row.appendChild(doc.createTextNode(' ' + t(f.labelKey)));
    feats.appendChild(row);
  }
  wrap.appendChild(feats);

  appendRadioField(wrap, doc, t('circle.wizard.create.rotation_mode'), state.keyRotationMode, KEY_ROTATION_MODES,
    (v) => { state.keyRotationMode = v; rerender(); });

  appendField(wrap, doc, t('circle.wizard.create.rotation_days'), 'rotationDays',
    String(state.rotationDays),
    (v) => { state.rotationDays = Math.max(1, Math.min(365, parseInt(v, 10) || 30)); },
    { type: 'number',
      hint: t('circle.wizard.create.rotation_days_hint') });

  container.appendChild(wrap);
  renderActions(container, doc, [
    { label: t('common.back'),  onClick: onBack,   kind: 'secondary' },
    { label: t('common.cancel'),  onClick: onCancel, kind: 'secondary' },
    { label: t('circle.wizard.create.review_button'),  onClick: onNext, kind: 'primary', disabled: !uriOk(), validate: 'pod-uri' },
  ]);
}

function renderReviewStep(container, doc, state, onBack, onCancel, rerender, onSubmit) {
  const wrap = makeBody(doc, t('circle.wizard.create.step_review'), t('circle.wizard.create.step_review_intro'));

  const dl = doc.createElement('dl');
  dl.className = 'cc-wizard-review';
  // what was chosen — the defaults included, so the review never shows an empty value (type, purpose, rules)
  appendReview(dl, doc, t('circle.wizard.create.review_name'),           state.name);
  appendReview(dl, doc, t('circle.wizard.create.review_kind'),           t(`circle.kind.${state.kind ?? 'other'}`));
  appendReview(dl, doc, t('circle.wizard.create.purpose'),               purposeOrDefault(state, t));
  appendReview(dl, doc, t('circle.wizard.create.review_persona'),  founderPersonaName(state, t) ?? t('circle.wizard.create.review_persona_minimal'));
  if (state.tags)    appendReview(dl, doc, t('circle.wizard.create.review_tags'), state.tags);
  appendReview(dl, doc, t('circle.wizard.create.access'),   labelOf(ACCESS_POLICIES, state.accessPolicy));
  appendReview(dl, doc, t('circle.wizard.create.leave'),    labelOf(LEAVE_POLICIES, state.leavePolicy));
  appendReview(dl, doc, t('circle.wizard.create.review_conflict'), labelOf(CONFLICT_POLICIES, state.conflictPolicy));
  appendReview(dl, doc, t('circle.wizard.create.reveal_label'),    t(revealPolicyLabelKey(state)));
  // the rest only when the person opened "Geavanceerd" and so saw it
  if (state.advanced === true) {
    appendReview(dl, doc, t('circle.wizard.create.review_expiry'),   `${state.inviteExpiresInHours} h`);
    appendReview(dl, doc, t('circle.invite.ceiling_review'), String(state.inviteMaxRedemptions));
    // 5.5a — render each non-empty rules-doc field on its own row.
    for (const q of RULES_QUESTIONS) {
      if (q.key === 'purpose') continue;   // shown above via state.purpose
      const v = state.rulesDoc?.[q.key];
      if (v) appendReview(dl, doc, t(`circle.rules.q.${q.key}`), v, { pre: true });
    }
    // 5.5c — list named offerings with their axes.
    const namedOfferings = (state.offerings ?? []).filter((s) => s?.name?.trim());
    if (namedOfferings.length > 0) {
      const offeringsSummary = namedOfferings
        .map((s) => `${s.name} — ${s.openness}/${s.posture}/${s.status}/${s.radius}`)
        .join('\n');
      appendReview(dl, doc, t('circle.wizard.create.review_offerings'), offeringsSummary, { pre: true });
    }
    appendReview(dl, doc, t('circle.wizard.create.review_storage'),        labelOf(STORAGE_POLICIES, state.storagePolicy));
    // every axis the person could change, read back before the create
    const choice = (list, id) => { const o = list.find((x) => x.id === id); return o ? t(o.labelKey) : '—'; };
    appendReview(dl, doc, t('circle.settings.llmTool'),        choice(LLM_TOOL_CHOICES, state.llmTool));
    appendReview(dl, doc, t('circle.settings.agents'),         choice(AGENTS_CHOICES, state.agents));
    appendReview(dl, doc, t('circle.settings.whoDecides'),     t(`circle.settings.whoDecides_opt.${state.consensusRequired === true ? 'admin-quorum' : 'any-admin'}`));
    appendReview(dl, doc, t('circle.settings.features'),       FEATURE_CHOICES.filter((f) => state.features?.[f.id] === true).map((f) => t(f.labelKey)).join(', ') || '—');
    if (state.groupPodUri) appendReview(dl, doc, t('circle.wizard.create.review_pod'), state.groupPodUri);
    appendReview(dl, doc, t('circle.wizard.create.review_rotation'),   labelOf(KEY_ROTATION_MODES, state.keyRotationMode));
    appendReview(dl, doc, t('circle.wizard.create.review_rotation_days'),  String(state.rotationDays));
  }
  wrap.appendChild(dl);

  if (state.submitError) {
    const err = doc.createElement('div');
    err.className = 'cc-wizard-error';
    err.textContent = state.submitError;
    wrap.appendChild(err);
  }
  if (state.submitting) {
    const status = doc.createElement('div');
    status.className = 'cc-wizard-submitting';
    status.textContent = t('circle.wizard.create.creating');
    wrap.appendChild(status);
  }

  container.appendChild(wrap);
  renderActions(container, doc, [
    { label: t('common.back'),         onClick: onBack,                       kind: 'secondary', disabled: state.submitting },
    { label: t('common.cancel'),         onClick: onCancel,                     kind: 'secondary', disabled: state.submitting },
    { label: t('circle.wizard.create.create_button'), onClick: onSubmit,                     kind: 'primary',   disabled: state.submitting },
  ]);
}

function renderSuccessStep(container, doc, state, onClose) {
  const wrap = makeBody(doc, t('circle.wizard.create.created_title'), t('circle.wizard.create.created_intro', { circleId: state.successResult.groupId }));

  // Encode {kind, groupId, code, expiresAt, adminPeerAddr?} as a onderling-invite://
  // URL so the invitee can paste a single string into /join-group.  The
  // wizard's decoder reads `kind` to pick the right substrate path; if
  // `adminPeerAddr` is set, the joiner falls back to a peer-redeem when its
  // local substrate has no copy of the code (cross-browser/-device).
  const inviteUrl = encodeMembershipCodeUrl(state.successResult);

  // ── QR block (primary on mobile — scan + done) ──
  const qrLabel = doc.createElement('div');
  qrLabel.className = 'cc-wizard-field-label';
  qrLabel.textContent = t('circle.wizard.create.qr_hint');
  wrap.appendChild(qrLabel);

  const canvas = doc.createElement('canvas');
  canvas.className = 'cc-field-qr-canvas';
  canvas.width = 240; canvas.height = 240;
  canvas.style.display = 'block';
  canvas.style.maxWidth = '240px';
  canvas.style.background = '#fff';
  canvas.style.margin = '0.4rem auto';
  wrap.appendChild(canvas);

  // Lazy-load qrcode; renders into the canvas.
  import('qrcode').then((mod) => {
    const qrcode = mod.default ?? mod;
    qrcode.toCanvas(canvas, inviteUrl, {
      width: 240, margin: 1, errorCorrectionLevel: 'M',
    }, (err) => {
      if (err && typeof console !== 'undefined') {
        console.warn('[createGroupWizard] QR render failed', err);
      }
    });
  }).catch((err) => {
    if (typeof console !== 'undefined') {
      console.warn('[createGroupWizard] qrcode lib failed to load', err);
    }
  });

  // ── URL block (fallback / desktop copy-paste) ──
  const urlRow = doc.createElement('div');
  urlRow.className = 'cc-wizard-code-row';
  const urlText = doc.createElement('code');
  urlText.className = 'cc-wizard-code';
  urlText.textContent = inviteUrl;
  urlText.style.fontSize = '0.65rem';
  urlText.style.wordBreak = 'break-all';
  urlRow.appendChild(urlText);

  const copyUrlBtn = doc.createElement('button');
  copyUrlBtn.type = 'button';
  copyUrlBtn.className = 'cc-wizard-btn cc-wizard-btn-secondary';
  copyUrlBtn.textContent = t('circle.wizard.create.copy_url');
  copyUrlBtn.addEventListener('click', () => {
    try {
      void navigator.clipboard.writeText(inviteUrl);
      copyUrlBtn.textContent = t('circle.wizard.create.copied');
      setTimeout(() => { copyUrlBtn.textContent = t('circle.wizard.create.copy_url'); }, 1500);
    } catch { /* clipboard API unavailable */ }
  });
  urlRow.appendChild(copyUrlBtn);
  wrap.appendChild(urlRow);

  // ── Raw code block (fallback for voice / SMS share) ──
  const codeLabel = doc.createElement('div');
  codeLabel.className = 'cc-wizard-field-label';
  codeLabel.style.marginTop = '0.8rem';
  codeLabel.textContent = t('circle.wizard.create.share_parts');
  wrap.appendChild(codeLabel);

  const idRow = doc.createElement('div');
  idRow.className = 'cc-wizard-code-row';
  const idText = doc.createElement('code');
  idText.className = 'cc-wizard-code';
  idText.textContent = `groupId: ${state.successResult.groupId}`;
  idRow.appendChild(idText);
  wrap.appendChild(idRow);

  const codeRow = doc.createElement('div');
  codeRow.className = 'cc-wizard-code-row';
  const codeText = doc.createElement('code');
  codeText.className = 'cc-wizard-code';
  codeText.textContent = `code: ${state.successResult.code}`;
  codeRow.appendChild(codeText);
  const copyCodeBtn = doc.createElement('button');
  copyCodeBtn.type = 'button';
  copyCodeBtn.className = 'cc-wizard-btn cc-wizard-btn-secondary';
  copyCodeBtn.textContent = t('circle.wizard.create.copy_code');
  copyCodeBtn.addEventListener('click', () => {
    try {
      void navigator.clipboard.writeText(state.successResult.code);
      copyCodeBtn.textContent = t('circle.wizard.create.copied');
      setTimeout(() => { copyCodeBtn.textContent = t('circle.wizard.create.copy_code'); }, 1500);
    } catch { /* clipboard API unavailable */ }
  });
  codeRow.appendChild(copyCodeBtn);
  wrap.appendChild(codeRow);

  const expires = state.successResult.expiresAt
    ? new Date(state.successResult.expiresAt).toLocaleString()
    : '(no expiry)';
  const hint = doc.createElement('p');
  hint.className = 'cc-wizard-blurb';
  hint.style.marginTop = '0.8rem';
  hint.textContent = `Expires ${expires}.  After expiry: /rotate-code to mint a fresh one.  ⚠️ This is the ONLY time the code is shown — save it now.`;
  wrap.appendChild(hint);

  container.appendChild(wrap);
  renderActions(container, doc, [
    { label: t('common.done'), onClick: onClose, kind: 'primary' },
  ]);
}

function encodeMembershipCodeUrl(result) {
  const payload = {
    kind:      'membershipCode',
    groupId:   result.groupId,
    code:      result.code,
    expiresAt: result.expiresAt,
    // Optional: admin's peer address for peer-redeem fallback when the
    // joiner has no local copy of the code (cross-browser/-device).
    ...(result.adminPeerAddr ? { adminPeerAddr: result.adminPeerAddr } : {}),
    // 2026-05-24 — embed the rules object so the joiner's wizard can
    // show them without needing to fetch from the admin's substrate
    // (joiner has no local group-rules item for groups they haven't
    // joined yet).  Compact: only the fields with values.
    ...(result.rules ? { rules: result.rules } : {}),
  };
  const json = JSON.stringify(payload);
  if (typeof globalThis.btoa !== 'function') return `onderling-invite://${json}`;
  const b64 = globalThis.btoa(json)
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `onderling-invite://${b64}`;
}

/* ─── helpers ──────────────────────────────────────────────── */

function makeBody(doc, heading, blurb) {
  const wrap = doc.createElement('div');
  wrap.className = 'cc-wizard-body';
  const h = doc.createElement('h3');
  h.textContent = heading;
  wrap.appendChild(h);
  if (blurb) {
    const p = doc.createElement('p');
    p.className = 'cc-wizard-blurb';
    p.textContent = blurb;
    wrap.appendChild(p);
  }
  return wrap;
}

function appendField(wrap, doc, label, name, value, onInput, extra = {}) {
  const labelEl = doc.createElement('label');
  labelEl.className = 'cc-wizard-field';
  const labelText = doc.createElement('span');
  labelText.className = 'cc-wizard-field-label';
  labelText.textContent = label;
  labelEl.appendChild(labelText);
  const input = doc.createElement('input');
  input.type = extra.type ?? 'text';
  input.className = `cc-wizard-input${extra.monospace ? ' cc-wizard-input-mono' : ''}`;
  input.value = value;
  if (extra.placeholder) input.placeholder = extra.placeholder;
  input.addEventListener('input', () => onInput(input.value));
  labelEl.appendChild(input);
  if (extra.hint) {
    const hint = doc.createElement('span');
    hint.className = 'cc-wizard-field-hint';
    hint.textContent = extra.hint;
    labelEl.appendChild(hint);
  }
  wrap.appendChild(labelEl);
}

function appendRadioField(wrap, doc, label, value, options, onPick, opts = {}) {
  // N2 — `opts.consequenceGroup` lights up a per-option ⓘ ("Gevolgen
  // als je dit kiest…") for any option registered in optionConsequences.
  const consequenceGroup = opts.consequenceGroup ?? null;
  const group = doc.createElement('fieldset');
  group.className = 'cc-wizard-radio-group';
  const legend = doc.createElement('legend');
  legend.className = 'cc-wizard-field-label';
  legend.textContent = label;
  group.appendChild(legend);
  for (const o of options) {
    const optWrap = doc.createElement('div');
    optWrap.className = 'cc-radio-option';
    const row = doc.createElement('label');
    row.className = 'cc-wizard-radio';
    const input = doc.createElement('input');
    input.type = 'radio';
    input.name = `radio-${legend.textContent}`;
    input.value = o.id;
    input.checked = value === o.id;
    input.addEventListener('change', () => onPick(o.id));
    row.appendChild(input);
    row.appendChild(doc.createTextNode(' ' + o.label));

    const key = consequenceGroup ? consequenceKeyFor(consequenceGroup, o.id) : null;
    if (key) {
      // ⓘ button (inside the label so it sits inline, but a <button>
      // inside a <label> does NOT toggle the radio) + a hidden note.
      const info = doc.createElement('button');
      info.type = 'button';
      info.className = 'cc-radio-info';
      info.textContent = 'ⓘ';
      info.title = t('common.consequences');
      info.setAttribute('aria-label', t('common.consequences'));
      info.setAttribute('aria-expanded', 'false');
      const note = doc.createElement('p');
      note.className = 'cc-radio-consequence';
      note.textContent = t(key);
      note.hidden = true;
      info.addEventListener('click', (e) => {
        e.preventDefault();
        note.hidden = !note.hidden;
        info.setAttribute('aria-expanded', String(!note.hidden));
      });
      row.appendChild(info);
      optWrap.appendChild(row);
      optWrap.appendChild(note);
    } else {
      optWrap.appendChild(row);
    }
    group.appendChild(optWrap);
  }
  wrap.appendChild(group);
}

// N1 — neighbourhood chat advice banner + the open-chat toggle.  The banner's
// emphasis tracks the recommendation mode (`advise-off` is the loudest;
// `ask` is neutral).  The toggle writes through `setChatEnabled` so a
// user override is remembered (`chatUserSet`).
// N3 — "Extra roles (optional)" checklist.  A circle defaults to
// admin + member; the admin opts into a starter role from a template.
// Each row shows the role name + a "what it can do" note.  Selected ids
// persist into rules.roles at submit.
function appendRoleChecklist(wrap, doc, state, rerender) {
  const group = doc.createElement('fieldset');
  group.className = 'cc-wizard-radio-group';
  const legend = doc.createElement('legend');
  legend.className = 'cc-wizard-field-label';
  legend.textContent = t('role.extraRolesLabel');
  group.appendChild(legend);
  const hint = doc.createElement('p');
  hint.className = 'cc-radio-consequence';
  hint.style.cssText = 'margin-left:0;border-left:none;padding-left:0';
  hint.textContent = t('role.extraRolesHint');
  group.appendChild(hint);

  const selected = Array.isArray(state.extraRoles) ? state.extraRoles : [];
  for (const tid of ROLE_TEMPLATE_IDS) {
    const tpl = ROLE_TEMPLATES[tid];
    const optWrap = doc.createElement('div');
    optWrap.className = 'cc-radio-option';
    const row = doc.createElement('label');
    row.className = 'cc-wizard-toggle';
    const cb = doc.createElement('input');
    cb.type = 'checkbox';   // sets: form — a role the new circle offers (the create wizard)
    cb.checked = selected.includes(tid);
    cb.dataset.role = tid;
    cb.addEventListener('change', () => {
      Object.assign(state, toggleRole(state, tid));
      rerender();
    });
    row.appendChild(cb);
    row.appendChild(doc.createTextNode(' ' + t(tpl.labelKey)));
    optWrap.appendChild(row);
    const note = doc.createElement('p');
    note.className = 'cc-radio-consequence';
    note.textContent = t(tpl.descKey);
    optWrap.appendChild(note);
    group.appendChild(optWrap);
  }
  wrap.appendChild(group);
}

function appendChatAdvice(wrap, doc, state, rerender) {
  const adv = chatAdvice(state);
  if (adv.reasonKey) {
    const note = doc.createElement('p');
    note.className = `cc-wizard-advice cc-wizard-advice-${adv.mode}`;
    note.textContent = t(adv.reasonKey);
    wrap.appendChild(note);
  }
  const row = doc.createElement('label');
  row.className = 'cc-wizard-toggle';
  const cb = doc.createElement('input');
  cb.type = 'checkbox';   // sets: form — the new circle's chat (the create wizard)
  cb.checked = !!state.features?.chat;
  cb.addEventListener('change', () => {
    Object.assign(state, setChatEnabled(state, cb.checked));
    rerender();
  });
  row.appendChild(cb);
  row.appendChild(doc.createTextNode(' ' + t('circle.chatToggle')));
  wrap.appendChild(row);
}

function appendReview(dl, doc, label, value, opts = {}) {
  const dt = doc.createElement('dt');
  dt.textContent = label;
  const dd = doc.createElement('dd');
  if (opts.pre) {
    const pre = doc.createElement('pre');
    pre.className = 'cc-wizard-review-pre';
    pre.textContent = value;
    dd.appendChild(pre);
  } else {
    dd.textContent = value;
  }
  dl.appendChild(dt);
  dl.appendChild(dd);
}

function renderActions(container, doc, buttons) {
  const row = doc.createElement('div');
  row.className = 'cc-wizard-actions';
  for (const b of buttons) {
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = `cc-wizard-btn cc-wizard-btn-${b.kind ?? 'secondary'} ${b.className ?? ''}`.trim();
    btn.textContent = b.label;
    btn.disabled = !!b.disabled;
    if (b.validate) btn.setAttribute('data-cc-validate', b.validate);
    btn.addEventListener('click', b.onClick);
    row.appendChild(btn);
  }
  container.appendChild(row);
}

// slugify, isValidSlug, labelOf, buildRulesObjectFromState, finalSubmit
// moved to../../core/wizards/createGroupState.js.
