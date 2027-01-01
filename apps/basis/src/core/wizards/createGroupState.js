/**
 * createGroup — state-machine helpers lifted from
 * src/web/wizards/createGroupWizard.js (2026-05-24).
 *
 * Zero DOM — pure value transforms + policy catalogues + the
 * finalSubmit substrate chain.  The web wizard's render layer
 * keeps the DOM construction (5 steps + success screen);
 * basis-mobile's RN wizard imports these helpers verbatim.
 */
import { CIRCLE_STORAGE_POSTURE_NAMES, DEFAULT_CIRCLE_STORAGE_POSTURE, posturePodUriRequired } from '@onderling/pod-routing';
import { isPodUrl } from '../../v2/connectionPoints.js';
import { circleAppsNarrowing } from '../../v2/circleCatalogueScope.js';
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';


// 5.5a — Step 3 captures the structured v2 rules doc instead of a
// single free-text field.  The renderers iterate `RULES_QUESTIONS`
// (purpose is handled by Step 1; the rules step shows the other five).
import {
  DEFAULT_RULES_DOC, buildRulesDoc, RULES_FIELDS,
} from '../../v2/circleRules.js';
// 5.5c — Step 4 captures the v2 offering list (the four axes per offering).
// `normalizeOffering` coerces partial rows; `DEFAULT_OFFERING` seeds a new row.
import { OFFERING_AXES, DEFAULT_OFFERING, normalizeOffering } from '@onderling/kring-host/circleOfferings';
export { OFFERING_AXES };
// β.4 — kind-aware "+ new circle" templates.  Picking a kind in Step 1
// pre-fills the policy axes (features / revealPolicy / pod / llmTool /
// agents / consensusRequired) with the matching template's defaults
// for any axis the user hasn't already overridden.
import { applyTemplate, markAxisTouched, CIRCLE_KINDS, SIZE_BANDS, recommendChat } from '../../v2/circleTemplates.js';
import { CIRCLE_POLICY_ENUMS, CIRCLE_FEATURES, DRAWN_SAMPLE_ENABLED } from '../../v2/circlePolicy.js';
import { INVITE_CEILING_FALLBACK } from '@onderling-app/pinboard/lib/inviteCeiling';
import { ROLE_TEMPLATE_IDS, applyRoleTemplates } from '../../v2/roleTemplates.js';
export { CIRCLE_KINDS, SIZE_BANDS, ROLE_TEMPLATE_IDS };
// The persona a circle is FOUNDED as — the join wizard's list, read the same way (one reader, two wizards).
import { loadPersonas, loadPriorHandles, handleSuggestions, isValidName, personaLabel } from './joinGroupState.js';
import { DEFAULT_PERSONA } from '../../v2/contactPersona.js';
export { loadPersonas, isValidName, personaLabel };

// How long the founder's release may take after the create has answered — it runs after the wizard, never in it.
// Parameter register (#36), device-scoped, internal.
const RELEASE_TIMEOUT_MS = param({ key: 'createWizard.releaseTimeoutMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 15_000 });
// The circle's policy is a LOCAL write after the create; bounded so a stuck store cannot hold the wizard open.
export const POLICY_WRITE_BOUND_MS = param({ key: 'createWizard.policyWriteBoundMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 3_000 });

/* ─── Policy catalogues ───────────────────────────────────────── */

export const ACCESS_POLICIES = Object.freeze([
  { id: 'invite-only', label: 'Invite only (admins issue invites)' },
  { id: 'request',     label: 'Request to join (admins approve)' },
  { id: 'open',        label: 'Open (anyone with the circle id joins)' },
]);

export const LEAVE_POLICIES = Object.freeze([
  { id: 'anyone',       label: 'Anyone can leave at any time' },
  { id: 'notify-first', label: 'Leavers notify the circle before going' },
]);

/** The conflict answer → the class that decides a removal (the drawn pair is `random-sample`, size 2, unanimous). */
export const CONFLICT_TO_CLASS = Object.freeze({ 'admin-decides': 'any-admin', mediation: 'random-sample', vote: 'member-vote' });

/** Every conflict answer the wizard knows. */
export const ALL_CONFLICT_POLICIES = Object.freeze([
  { id: 'admin-decides', label: 'Admin decides' },
  { id: 'mediation',     label: 'Mediation by two random members' },
  { id: 'vote',          label: 'Member vote' },
]);

/** The conflict answers the wizard OFFERS ("two random members mediate" only once the drawn sample is enabled). */
export const CONFLICT_POLICIES = Object.freeze(ALL_CONFLICT_POLICIES.filter((p) => DRAWN_SAMPLE_ENABLED || p.id !== 'mediation'));

/**
 * The wizard's storage choices. The IDS are not written here — they are the canonical posture names,
 * so a posture added to the vocabulary cannot be silently missing from the picker, and one removed
 * cannot linger in it. Only the wording is this file's.
 */
const STORAGE_POLICY_LABELS = {
  none:     'No pod (local only — simplest)',
  personal: 'Personal pods (each member keeps their own)',
  shared:   'One shared circle pod (needs a URI)',
  hybrid:   'Hybrid (per-member + circle pod — needs a URI)',
};
export const STORAGE_POLICIES = Object.freeze(
  CIRCLE_STORAGE_POSTURE_NAMES.map((id) => Object.freeze({ id, label: STORAGE_POLICY_LABELS[id] ?? id })),
);

export const KEY_ROTATION_MODES = Object.freeze([
  { id: 'admin-only',         label: 'Admin-only (rotation requires admin action)' },
  { id: 'peer-distributable', label: 'Peer-distributable (any active member can rotate)' },
]);

// 5.5c — Offerings is now its own step between Rules and Tech.  Renderers
// drive their step machinery off `STEP_NAMES.length`, so adding here
// promotes Tech→5 and Review→6 without touching the increment logic.
export const STEP_NAMES = Object.freeze(['Identity', 'Governance', 'Rules', 'Offerings', 'Tech', 'Review']);

/**
 * What the step dots SAY, one locale key per step — parallel to `STEP_NAMES`, which stays the canonical
 * list because renderers drive their step machinery off its length and its entries identify a step in
 * code. Two jobs had been sharing one array: the count, and the words a person reads. The words were
 * English, painted straight into both shells' dots, on a screen that is otherwise Dutch.
 */
export const STEP_LABEL_KEYS = Object.freeze([
  'circle.wizard.create.dot_identity',
  'circle.wizard.create.dot_governance',
  'circle.wizard.create.dot_rules',
  'circle.wizard.create.dot_offerings',
  'circle.wizard.create.dot_tech',
  'circle.wizard.create.dot_review',
]);

/**
 * THE SHORT PATH. Creating a circle asks only what a household needs — its name, then the invite (the success
 * screen) — and everything else keeps its default: the kind's template, key rotation on, no pod, the default rules.
 * The other steps are behind one "Geavanceerd" fold on the first step (`state.advanced`); opened, the wizard walks
 * every step as before. Step numbers keep their meaning (1 = identity … `REVIEW_STEP` = review) on both shells;
 * only the path through them changes.
 */
export const REVIEW_STEP = STEP_NAMES.length;
/** The steps this creation walks, in order (1-based). */
export function createSteps(state) {
  return state?.advanced === true ? STEP_NAMES.map((_, i) => i + 1) : [1, REVIEW_STEP];
}
/** The step after `state.step` on this path (the last stays the last). */
export function nextCreateStep(state) {
  const steps = createSteps(state);
  const i = steps.indexOf(state?.step);
  return steps[Math.min(i < 0 ? 0 : i + 1, steps.length - 1)];
}
/** The step before `state.step` on this path (the first stays the first). */
export function prevCreateStep(state) {
  const steps = createSteps(state);
  const i = steps.indexOf(state?.step);
  return steps[Math.max(i < 0 ? 0 : i - 1, 0)];
}
/** The step dots for this path: `{step, labelKey}` per step walked. */
export function createStepDots(state) {
  return createSteps(state).map((step) => ({ step, labelKey: STEP_LABEL_KEYS[step - 1] }));
}
/** Open or close the "Geavanceerd" fold. Closing it leaves what was set there in place — the person chose it. */
export function setAdvanced(state, on) {
  return { ...state, advanced: on === true };
}

/** The kinds the first step asks: the templates that exist, then "other" (no template: the neutral defaults). */
export const CREATE_KIND_CHOICES = Object.freeze([...CIRCLE_KINDS, 'other']);

/** The purpose a kind suggests: its own sentence, shown in the field where the person can change it; none for "other". */
export function suggestedPurpose(kind, t) {
  return CIRCLE_KINDS.includes(kind) && typeof t === 'function' ? t(`circle.wizard.create.default_purpose_${kind}`) : '';
}

/**
 * THE KIND, PICKED ON THE FIRST STEP: its template fills what the circle can do (`setKind`), and its sentence goes into
 * the purpose field as a suggestion the person sees. Another pick replaces a suggestion they did not touch; what they
 * typed stays. Nothing is chosen for them: a new circle has no kind until this is called.
 */
export function chooseKind(state, kind, t) {
  const before = String(state?.purpose ?? '');
  const untouched = !before.trim() || before === suggestedPurpose(state?.kind, t);
  const next = setKind(state, kind);
  return { ...next, kind, purpose: untouched ? suggestedPurpose(kind, t) : before };
}

/** The purpose a circle is made with: what the field holds. Nothing is filled in that the person did not see. */
export function purposeOrDefault(state) {
  return String(state?.purpose ?? '').trim();
}
/** The state as it is created: the defaults the short path did not ask for filled in (`t` for the purpose's words). */
export function withCreateDefaults(state, t) {
  return { ...state, purpose: purposeOrDefault(state, t) };
}

/** A fresh blank offering row for the wizard's "+ Add offering" affordance. */
export function newOfferingRow() {
  return { ...DEFAULT_OFFERING };
}

/* ─── Helpers ───────────────────────────────────────────────── */

/** Slugify a free-form name into a circle-id candidate. */
export function slugify(s) {
  return String(s ?? '').toLowerCase().trim()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 30);
}

/** Validate a circle id: lowercase, digits, _ / -; 3-30 chars. */
export function isValidSlug(s) {
  return typeof s === 'string'
    && /^[a-z0-9](?:[a-z0-9_-]{1,28}[a-z0-9])?$/.test(s);
}

/** Lookup a policy-option label by id, falling back to the id itself. */
export function labelOf(options, id) {
  return options.find((o) => o.id === id)?.label ?? id;
}

/**
 * β.4 — pick a kind and pre-fill policy axes from `circleTemplates`.
 *
 * Returns a new state object (does NOT mutate the input).  The merge
 * preserves every axis the user has already set — picking a kind only
 * fills the gaps.  Switching kinds is therefore essentially a no-op
 * for axes the previous kind already filled (see circleTemplates.js
 * header for the design call).
 *
 * @param {object} state — current wizard state
 * @param {string} kind  — kind picked (household / neighbourhood / friends / team)
 * @returns {object} new state with `kind` + policy axes filled
 */
export function setKind(state, kind) {
  const next = applyTemplate(state, kind);
  // ONE storage fact. The wizard's storage radio (`storagePolicy`) and the policy's `pod` axis are the
  // same choice, and the RADIO is the authority: its default is "No pod (local only — simplest)", and a
  // template's `pod` (every template says `personal` or `shared`) is a preference that only means
  // something once a pod is actually attached. They used to be two fields: the person's "No pod" went to
  // pinboard while the template's `personal` went into the policy the store reads — a phone circle created
  // "local only" ran pod-carried with no pod, and nothing fanned (W27, 2026-08-30).
  const storagePolicy = state?.storagePolicy ?? DEFAULT_CIRCLE_STORAGE_POSTURE;
  return { ...next, storagePolicy, pod: storagePolicy };
}

/**
 * The storage choices the radio offers. Without a connected pod there is one: a normal circle. A pod type made with no
 * pod only degraded to fan-out with a warning, so it is not offered until the person has connected a pod. `podConnected`
 * is what the host knows; a state that never says (a programmatic create) gets every choice, as before.
 * @param {{ podConnected?: boolean }} state
 */
export function storageChoices(state) {
  if (state?.podConnected === false) return STORAGE_POLICIES.filter((o) => o.id === 'none');
  return STORAGE_POLICIES.filter((o) => OFFERED_STORAGE_POSTURES.includes(o.id));
}

/**
 * What the wizard OFFERS (Frits, the UX-walk sitting, 2026-11-06): no pod, or one shared circle pod. Personal and hybrid
 * stay in the vocabulary (an existing circle keeps its posture, and its review still names it) but are not offered
 * until the companion brokers them; a person cannot pick what does not yet work end to end.
 */
export const OFFERED_STORAGE_POSTURES = Object.freeze(['none', 'shared']);

/** The person's storage choice — sets both names of the one fact and marks the axis as theirs. */
export function setStoragePolicy(state, value) {
  return markAxisTouched({ ...state, storagePolicy: value, pod: value }, 'pod');
}

/**
 * THE POD ADDRESS A PERSON TYPED, as every part of the app uses it: encoded, or null when it is no pod address. Checked
 * here, once, for both wizards. A space went on as typed: the invite drops an address with one (`isPodUrl`), so the circle
 * was made, showed as a shared-pod circle, and a member's post never arrived. Refused too is what the app takes nowhere
 * else (plain http beyond this machine), and what names no folder to write in (a question mark, a hash, a sign-in).
 * @param {string} text
 * @returns {string|null}
 */
export function podAddressOf(text) {
  let url;
  try { url = new URL(String(text ?? '').trim()); } catch { return null; }
  if (url.search || url.hash || url.username || url.password) return null;
  return isPodUrl(url.href) ? url.href : null;
}

/** Whether the storage choice needs the circle's pod address. */
export const needsPodAddress = (state) => posturePodUriRequired(state?.storagePolicy);
/** Whether the storage choice has the address it needs. */
export const podAddressOk = (state) => !needsPodAddress(state) || podAddressOf(state.groupPodUri) !== null;
/** What the field says while it holds something that is no pod address (nothing while it is empty). */
export const podAddressProblem = (state, t) => (String(state?.groupPodUri ?? '').trim() && !podAddressOk(state) ? t('circle.wizard.create.pod_uri_refused') : null);
/** `submitError` when the create was stopped for the address; `submitErrorText` words it. */
const POD_ADDRESS_REFUSED = 'pod-address-refused';
/** What the review says went wrong. */
export const submitErrorText = (state, t) => (state?.submitError === POD_ADDRESS_REFUSED ? t('circle.wizard.create.pod_uri_refused') : (state?.submitError ?? null));

/* ─── Every axis the person's to change (a preset is a starting point) ─────── */

/** The LLM tool's choices — every value of the policy axis, worded by the settings screen's own keys. */
export const LLM_TOOL_CHOICES = Object.freeze(CIRCLE_POLICY_ENUMS.llmTool.map((id) => Object.freeze({ id, labelKey: `circle.settings.opt.${id}` })));
/** Whether agents may join — every value of the policy axis. */
export const AGENTS_CHOICES = Object.freeze(CIRCLE_POLICY_ENUMS.agents.map((id) => Object.freeze({ id, labelKey: `circle.settings.opt.${id}` })));
/** Every feature a circle can have — one switch each. */
export const FEATURE_CHOICES = Object.freeze(CIRCLE_FEATURES.map((id) => Object.freeze({ id, labelKey: `circle.settings.feat.${id}` })));

/** The person's LLM-tool choice (a value outside the axis is ignored). Survives a later switch of kind. */
export function setLlmTool(state, value) {
  return CIRCLE_POLICY_ENUMS.llmTool.includes(value) ? markAxisTouched({ ...state, llmTool: value }, 'llmTool') : state;
}
/** The person's agents choice. */
export function setAgents(state, value) {
  return CIRCLE_POLICY_ENUMS.agents.includes(value) ? markAxisTouched({ ...state, agents: value }, 'agents') : state;
}
/** Whether policy changes need the admins' agreement. */
export function setConsensus(state, on) {
  return markAxisTouched({ ...state, consensusRequired: on === true }, 'consensusRequired');
}
/** One feature on or off (chat keeps its own setter: its advice reads it). */
export function setFeature(state, name, on) {
  if (!CIRCLE_FEATURES.includes(name)) return state;
  if (name === 'chat') return setChatEnabled(state, on);
  const s = state && typeof state === 'object' ? state : {};
  return markAxisTouched({ ...s, features: { ...(s.features && typeof s.features === 'object' ? s.features : {}), [name]: on === true } }, `features.${name}`);
}

/* ─── N1 — neighbourhood size + chat advice ─────────────────────────────── */

/**
 * N1 — record the expected neighbourhood size (drives the chat recommendation).
 * Pure; does not mutate `features.chat` (the neighbourhood template already
 * defaults it OFF) — only the advice *strength* changes with size.
 *
 * @param {object} state
 * @param {'small'|'large'|null} size
 * @returns {object}
 */
export function setSize(state, size) {
  const s = state && typeof state === 'object' ? state : {};
  return { ...s, size: SIZE_BANDS.includes(size) ? size : null };
}

/**
 * N1 — explicit user override of the chat feature.  Marks `chatUserSet`
 * so any future re-derivation respects the user's choice.
 *
 * @param {object} state
 * @param {boolean} on
 * @returns {object}
 */
export function setChatEnabled(state, on) {
  const s = state && typeof state === 'object' ? state : {};
  // `chatUserSet` is kept for the advice logic that already reads it; `markAxisTouched` is what a kind
  // switch consults (decision 4). Both say the same thing about the same axis.
  return markAxisTouched({
    ...s,
    features:    { ...(s.features && typeof s.features === 'object' ? s.features : {}), chat: !!on },
    chatUserSet: true,
  }, 'features.chat');
}

/**
 * N1 — the chat recommendation for the current (kind, size) — what the
 * wizard renders as an advice banner next to the chat toggle.
 *
 * @param {object} state
 * @returns {{ value: boolean, mode: string, reasonKey: string|null }}
 */
export function chatAdvice(state) {
  const s = state && typeof state === 'object' ? state : {};
  return recommendChat({ kind: s.kind ?? null, size: s.size ?? null });
}

/* ─── N3 — extra role templates (admin opt-in) ──────────────────── */

/**
 * N3 — toggle an extra-role template on/off in the wizard state.  Only
 * known template ids are accepted.
 *
 * @param {object} state
 * @param {string} templateId
 * @returns {object}
 */
export function toggleRole(state, templateId) {
  const s = state && typeof state === 'object' ? state : {};
  if (!ROLE_TEMPLATE_IDS.includes(templateId)) return { ...s };
  const cur = Array.isArray(s.extraRoles) ? s.extraRoles : [];
  const next = cur.includes(templateId)
    ? cur.filter((id) => id !== templateId)
    : [...cur, templateId];
  return { ...s, extraRoles: next };
}

/**
 * N1+E8 — the circle-policy patch the create wizard persists onto the
 * new circle (features incl. the neighbourhood chat-off default, plus the
 * template's reveal/pod/llm/agents/consensus axes).  Only includes axes
 * a template actually filled.  Shared by the web + RN wizards so both
 * write the same policy.
 *
 * @param {object} state
 * @returns {object} patch for circlePolicyStore.update
 */
export function policyPatchFromState(state) {
  const s = state && typeof state === 'object' ? state : {};
  const patch = {};
  if (s.features && typeof s.features === 'object') patch.features = s.features;
  for (const ax of ['revealPolicy', 'llmTool', 'agents', 'storagePosture']) {
    if (s[ax] !== undefined) patch[ax] = s[ax];
  }
  // The storage choice IS the policy's `pod` axis: `setKind` seeds it from the template and
  // `setStoragePolicy` sets it to the person's choice (both keep `storagePolicy` equal to it). A wizard
  // that picked neither writes nothing — the policy keeps its own default, as for every other axis.
  if (s.pod !== undefined) patch.pod = s.pod;
  // The wizard's "decide together?" axis COMPILES to the decision table (the decision-kind
  // unification): true → policy changes need admin agreement (admin-quorum); false → an admin
  // saves directly (any-admin, the lived default). The boolean never reaches the policy shape.
  if (s.consensusRequired !== undefined) {
    patch.governance = { changePolicy: s.consensusRequired ? 'admin-quorum' : 'any-admin' };
  }
  // The conflict question COMPILES too (Frits 2026-11-10: make the mediation real): who decides a removal (and a
  // report, which rides the removal class) is what the founder answered. It used to be text in the rules, read by
  // nothing, while any one admin removed whoever they liked.
  const removal = s.conflictPolicy === 'mediation' && !DRAWN_SAMPLE_ENABLED ? null : CONFLICT_TO_CLASS[s.conflictPolicy];   // the drawn sample is held back
  if (removal) {
    patch.governance = { ...(patch.governance ?? {}), removeMember: removal };
    if (removal === 'random-sample') patch.decisionSample = { size: 2, rule: 'unanimous' };   // two drawn members, both agree
  }
  // Decision 3 — the two fields the reader has always asked for and nobody ever wrote. Without them a
  // circle cannot remember which template made it, so its conversation has no relation to the kind its
  // creator chose (S3/J-CW2, J-CW3).
  if (typeof s.kind === 'string' && s.kind) patch.kind = s.kind;
  if (s.conversationKinds !== undefined) patch.conversationKinds = s.conversationKinds;
  return patch;
}

/* ─── Initial state ─────────────────────────────────────────── */

export function initialState() {
  // NO KIND until the person picks one on the first step (`chooseKind`): the neutral template fills the axes meanwhile,
  // and the step cannot be left without a kind (`identityComplete`). Who sees whose name stays per pair until someone
  // chooses "everyone" under Geavanceerd (`setRevealPolicy`) or in settings afterwards; held as a touched axis, so no
  // kind picked moves it — only the reveal choice itself does.
  return markAxisTouched({ ...setKind(blankState(), null), kind: null, revealPolicy: 'pairwise' }, 'revealPolicy');
}

/** Who sees whose name in the circle — the choice under Geavanceerd, worded for both shells and the review. */
export const REVEAL_POLICIES = Object.freeze([
  Object.freeze({ id: 'pairwise', labelKey: 'circle.wizard.create.reveal_pairwise' }),
  Object.freeze({ id: 'open',     labelKey: 'circle.wizard.create.reveal_open' }),
]);
/** The person's reveal choice — marked as theirs, so a later kind pick does not move it. */
export function setRevealPolicy(state, value) {
  if (!REVEAL_POLICIES.some((p) => p.id === value)) return state;
  return markAxisTouched({ ...state, revealPolicy: value }, 'revealPolicy');
}
/** The reveal policy in words ("per paar"), for the review — never empty. */
export function revealPolicyLabelKey(state) {
  return (REVEAL_POLICIES.find((p) => p.id === state?.revealPolicy) ?? REVEAL_POLICIES[0]).labelKey;
}

function blankState() {
  return {
    step: 1,                          // 1..REVIEW_STEP
    // the "Geavanceerd" fold: closed, the wizard is name → review (`createSteps`)
    advanced:              false,
    // Step 1 — identity & purpose
    name:                  '',
    // The FOUNDER's handle — asked only when their profile has none (`loadFounderHandle`): a founder without one
    // reached every member as `peer-xxxxxx` (walk, 2026-10-08). The join wizard's field, validation and suggestions.
    needsHandle:           false,
    handle:                '',
    handleSuggestions:     [],
    groupId:               '',
    purpose:               '',
    tags:                  '',
    // β.4 — kind picker.  Set via `setKind(state, kind)` which also
    // pre-fills the policy axes from the matching template.  Unset by
    // default so the wizard renders the picker before any template
    // applies.
    kind:                  null,
    // N1 — expected neighbourhood size; drives the chat-feature advice (large
    // neighbourhood → advise chat off; small → ask).  null until chosen.
    size:                  null,
    // N1 — true once the user explicitly toggles the chat feature, so
    // a later re-derivation respects their choice over the template.
    chatUserSet:           false,
    // N3 — extra role templates the admin opted into (ids from
    // ROLE_TEMPLATE_IDS).  Persisted as `rules.roles` at submit.
    extraRoles:            [],
    // Step 2 — members & governance (admins are made later, from the Members tab — `setMemberRole`)
    accessPolicy:          'invite-only',
    leavePolicy:           'anyone',
    // Step 3 — rules & conflict
    // 5.5a — structured v2 rules doc (purpose syncs from Step 1 at submit).
    rulesDoc:              { ...DEFAULT_RULES_DOC },
    conflictPolicy:        DRAWN_SAMPLE_ENABLED ? 'mediation' : 'admin-decides',   // mediation is held back for the alpha
    // Step 4 — offerings (5.5c): a list of `{name,openness,posture,status,radius}`
    // rows; rows without a name are dropped at submit.
    offerings:             [],
    // Step 4 — tech & storage
    keyRotationMode:       'admin-only',
    rotationDays:          30,
    inviteExpiresInHours:  1,
    // B5 — the circle-level CEILING on how many people one of its invites may admit. `setKind`
    // pre-fills it from the kind (`inviteCeilingForKind`); this is what a circle created WITHOUT
    // picking a kind gets, and it is deliberately the same number the substrate falls back to for a
    // circle whose rules say nothing. One meaning of "nobody chose", not two.
    inviteMaxRedemptions:  INVITE_CEILING_FALLBACK,
    // Sealed by default, and the wizard does not ask (Frits, 2026-09-25): what a circle created WITHOUT a kind
    // gets, the same posture every template pre-fills. Unsealed is a setting an admin chooses afterwards.
    storagePosture:        'p2',
    storagePolicy:         DEFAULT_CIRCLE_STORAGE_POSTURE,
    groupPodUri:           '',
    // Which persona founds the circle (Frits 2026-09-24: the create wizard asks, the default preselected).
    // It decides which RELEASE rides onto the new circle — the lens — not whose key founds it: one identity
    // runs today, so the founding address is the default profile's whatever is picked. `null` = start
    // minimally (nothing released), the join wizard's same protective choice.
    persona:               DEFAULT_PERSONA,
    personas:              [],
    // Submission
    submitting:            false,
    submitError:           null,
    successResult:         null,
  };
}

/* ─── The circle's id ──────────────────────────────────────── */
// Not made here: the create mints it from the facts of its creation (founder, commitment, first person key, nonce),
// for the persona picked, in the one act that founds it (the agent's createGroupV2 seam, foundingFacts.js
// `mintAtCreate`). A name-derived id once let two circles share one (2026-08-28); one minted before the create let a
// nonce wait between two calls. Only a circle that exists has an id.

/* ─── The founding persona ─────────────────────────────────── */

/**
 * Hand the picker its list, and keep the choice honest against it: a persona that is on the list stays chosen,
 * `null` ("start minimally") stays a choice, and a choice naming a persona that no longer exists falls back to
 * the default — never to a silent "nothing", which would release less than the person saw selected.
 * @param {object} state
 * @param {Array<{id: string, name: string}>} personas   `loadPersonas`' output
 */
export function withPersonas(state, personas) {
  const list = Array.isArray(personas) ? personas : [];
  const chosen = state.persona;
  const keep = chosen === null || list.some((p) => p.id === chosen);
  return { ...state, personas: list, persona: keep ? chosen : DEFAULT_PERSONA };
}

/** The founding persona's name as the review shows it; `null` when the founder starts minimally. */
/**
 * Does the founder still need a handle? Only when their profile has none — then the identity step asks for one, with the
 * join wizard's suggestions (their own prior handles first). Pure state out; an unreadable profile asks nothing.
 * @returns {Promise<{needsHandle: boolean, handleSuggestions: string[]}>}
 */
export async function loadFounderHandle({ callSkill } = {}) {
  if (typeof callSkill !== 'function') return { needsHandle: false, handleSuggestions: [] };
  let entry = null;
  try { entry = (await callSkill('pinboard', 'getMyProfile', {}))?.entry ?? null; } catch { return { needsHandle: false, handleSuggestions: [] }; }
  if (!entry || (typeof entry.handle === 'string' && entry.handle.trim())) return { needsHandle: false, handleSuggestions: [] };
  const prior = await loadPriorHandles({ callSkill });
  const profileName = typeof entry.displayName === 'string' ? entry.displayName : '';
  return { needsHandle: true, priorHandles: prior, profileName, handleSuggestions: founderHandleSuggestions({ profileName, prior }) };
}

/**
 * THE NAME THE FOUNDER IS OFFERED: their own name first, as they write it: the name of the persona the circle is
 * founded as, else the profile's name ("Tester B"), then the names they used before. A prior name never pushes the
 * own name out: a walk (2026-11-05) offered only "pzwopwk1", an id-derived handle from an earlier circle, to a person
 * called "Tester B".
 *
 * @param {{ personaName?: string|null, profileName?: string|null, prior?: string[] }} a
 * @returns {string[]}  at most 8, valid names, no repeats
 */
export function founderHandleSuggestions({ personaName = null, profileName = null, prior = [] } = {}) {
  const fromName = (n) => (typeof n === 'string' && isValidName(n) ? [n.trim()] : []);
  const own = [...fromName(personaName), ...fromName(profileName)];
  const before = handleSuggestions(Array.isArray(prior) ? prior : []);
  return [...new Set([...own, ...before])].slice(0, 8);
}

/** The founder's suggestions for the wizard as it stands now — the persona picked in it names the first one. */
export function founderHandleSuggestionsFor(state) {
  const p = (state?.personas ?? []).find((x) => x.id === state?.persona) ?? null;
  const personaName = p && typeof p.name === 'string' && p.name !== p.id ? p.name : null;
  return founderHandleSuggestions({ personaName, profileName: state?.profileName ?? null, prior: state?.priorHandles ?? [] });
}

/** Can the identity step be left? A name, a kind, and — when the founder needs one — a valid handle (the id is the create's). */
export function identityComplete(state) {
  if (!state?.name?.trim()) return false;
  if (!CREATE_KIND_CHOICES.includes(state.kind)) return false;   // the kind is asked, never assumed
  return !state.needsHandle || isValidName(String(state.handle ?? '').trim());
}

/**
 * What the first step still misses, as the locale key of the line above its grey next button ("Choose a kind of circle
 * to go on."), in the order the fields stand; null once `identityComplete` holds. A grey button that says nothing was
 * the step's quirk: the line names the one thing to do next.
 */
export function identityMissingKey(state) {
  if (!state?.name?.trim()) return 'circle.wizard.create.missing_name';
  if (state.needsHandle && !isValidName(String(state.handle ?? '').trim())) return 'circle.wizard.create.missing_handle';
  if (!CREATE_KIND_CHOICES.includes(state.kind)) return 'circle.wizard.create.missing_kind';
  return null;
}

export function founderPersonaName(state, t = null) {
  if (!state?.persona) return null;
  const p = (state.personas ?? []).find((x) => x.id === state.persona) ?? { id: state.persona };
  // The one persona label both wizards use (`personaLabel`) — a persona id never meets a person.
  if (typeof t === 'function') return personaLabel(p, t);
  return p.name ?? state.persona;
}

/* ─── Rules object + submit ────────────────────────────────── */

/**
 * Build the rules object from wizard state.  Shared by finalSubmit
 * (sent to substrate) and the invite-URL encoder (shipped to joiner).
 * Pure function — no side effects, easy to test.
 */
export function buildRulesObjectFromState(state) {
  const tags = String(state.tags ?? '')
    .split(',').map((s) => s.trim()).filter(Boolean);
  // 5.5a — Step 1's `purpose` is the canonical one-liner; it lives in
  // the rules doc too so joiners see it in the consent screen.
  const doc = buildRulesDoc({ ...state.rulesDoc, purpose: state.purpose });
  const rules = {
    tags:              tags.length > 0 ? tags : undefined,
    accessPolicy:      state.accessPolicy,
    leavePolicy:       state.leavePolicy,
    conflictPolicy:    state.conflictPolicy,
  };
  for (const k of RULES_FIELDS) {
    if (doc[k]) rules[k] = doc[k];
  }
  // 5.5c — embed normalised offerings (drop unnamed rows) in the rules
  // blob.  createGroupV2 spreads the blob verbatim, so the substrate
  // persists them under the group-rules item without needing its own
  // offerings arg (a dedicated substrate slot is a follow-up).
  // Read-accept a legacy in-memory `state.skills`; write the new
  // `rules.offerings` field + a transitional `rules.skills` alias so an
  // un-migrated reader of the persisted rules blob keeps working.
  const offeringRows = Array.isArray(state.offerings) ? state.offerings
    : (Array.isArray(state.skills) ? state.skills : []);
  if (offeringRows.length > 0) {
    const named = offeringRows.map(normalizeOffering).filter((s) => s.name.trim() !== '');
    if (named.length > 0) { rules.offerings = named; rules.skills = named; }
  }
  // N3 — persist the admin's opted-in extra roles (from templates) so
  // joiners receive them in the invite + consent screen.
  if (Array.isArray(state.extraRoles) && state.extraRoles.length > 0) {
    const roles = applyRoleTemplates(state.extraRoles);
    if (roles.length > 0) rules.roles = roles;
  }
  for (const k of Object.keys(rules)) {
    if (rules[k] === undefined) delete rules[k];
  }
  return rules;
}

/**
 * Encode the substrate's `{groupId, code, expiresAt, adminPeerAddr?, rules?}`
 * result into a `onderling-invite://<base32>` code (core inviteWire.js) the joiner
 * can paste into `/join-group`.  Lifted from web/createGroupWizard.js
 * 2026-05-27 so the mobile success-screen can reuse it.
 *
 * @param {{ groupId: string, code: string, expiresAt?: number, adminPeerAddr?: string, rules?: object }} result
 * @returns {string}
 */
export function encodeMembershipCodeUrl(result) {
  const payload = {
    kind:      'membershipCode',
    groupId:   result.groupId,
    code:      result.code,
    expiresAt: result.expiresAt,
    ...(result.adminPeerAddr ? { adminPeerAddr: result.adminPeerAddr } : {}),
    // B2 — the admin's NKN native address, so a pure-NKN joiner can route the
    // redeem to the admin (the pubKey adminPeerAddr isn't NKN-routable). Additive.
    ...(result.adminNknAddr ? { adminNknAddr: result.adminNknAddr } : {}),
    ...(result.rules    ? { rules:    result.rules    } : {}),
    // The circle's NAME (L55): the joiner names their circle from the invite alone. This whitelist
    // silently drops any field it does not know — that is the gotcha in the notes — so it goes here too.
    ...(typeof result.name === 'string' && result.name.trim() ? { name: result.name.trim() } : {}),
    // embed the circle's freedom template so the joiner can review + opt out of
    // OPT-OUTABLE capabilities at join (see circleConsent.js). Symmetric with the embedded rules doc.
    ...(result.capabilities && typeof result.capabilities === 'object' && !Array.isArray(result.capabilities) && Object.keys(result.capabilities).length
      ? { capabilities: result.capabilities } : {}),
    // the circle's apps travel as set: an empty list (every app switched off) is none, not absent (absent = every app)
    ...(circleAppsNarrowing(result) ? { apps: circleAppsNarrowing(result) } : {}),
    // Offering→property fold-in phase C — the circle's "offering-matching is ON here" charter
    // signal; the join wizard turns it into the visible pre-checked share-offerings default. Only
    // ever an explicit true; absent on older invites / non-matching circles (default-withhold).
    ...(result.offeringsMatching === true ? { offeringsMatching: true } : {}),
    // NKN+pod circle (J-NP3) — the pod disclosure + its url must ride the WIRE, not just the invite
    // object: this encoder whitelists, and until 2026-07-28 it silently DROPPED both fields, so a
    // joiner from a real pasted/scanned URI never saw the disclosure the object-path tests proved.
    // Url only ever beside the flag (a pod url on a non-pod invite is noise claiming to be a place).
    ...(result.podBacked === true ? { podBacked: true } : {}),
    ...(result.podBacked === true && typeof result.podUrl === 'string' ? { podUrl: result.podUrl } : {}),
    // The RELAY endpoint (invite-carries-endpoint decision) — how a pasted-invite joiner learns where
    // the circle lives; rule 1 records it on their device at join.
    ...(typeof result.relayUrl === 'string' ? { relayUrl: result.relayUrl } : {}),
  };
  return encodeInviteUri(payload);
}

// The wire form of an invite payload (`onderling-invite://…`), one writer and reader for every caller: the broadcast
// clamp re-encodes an already-built invite with it, past the field whitelist above (which once dropped fields silently).
export { encodeInviteUri } from '@onderling/core';
import { encodeInviteUri } from '@onderling/core';

/**
 * Final submission: build the `rules` blob from collected fields +
 * call createGroupV2.  Mutates state.submitting / state.submitError
 * / state.successResult.  Returns `{result?, state}`.
 *
 * On success: caller can post-process the result (the original web
 * wizard adds adminPeerAddr + rules into the result before stashing as
 * successResult; mobile may do the same in its own wrapper).
 *
 * It returns on the CREATE's answer. The founder's release runs after, bounded by `releaseTimeoutMs`, and its
 * outcome is `released` (a Promise<boolean>, also written to `result.releaseShared` when it settles) — never part
 * of the wizard's wait: a release to an unreachable agent once held "Creating circle…" for minutes over a circle
 * that already existed (walk, 2026-10-09).
 */
export async function finalSubmit({ state, callSkill, shareRelease = null, releaseTimeoutMs = RELEASE_TIMEOUT_MS }) {
  state.submitting  = true;
  state.submitError = null;
  // no connected pod → a normal circle, whatever a template or an earlier step left in the storage choice
  if (state.podConnected === false) {
    state.storagePolicy = 'none';
    state.pod = 'none';
    delete state.groupPodUri;
  }
  // the address goes on as the whole app uses it, or the circle is not made
  if (needsPodAddress(state) && state.groupPodUri) {
    const address = podAddressOf(state.groupPodUri);
    if (!address) {
      state.submitError = POD_ADDRESS_REFUSED;
      state.submitting  = false;
      return { state, released: Promise.resolve(false), named: Promise.resolve(false) };
    }
    state.groupPodUri = address;
  }
  // FOUNDING AS A PERSONA: the create is handed the persona, and the agent mints the circle's id in that act, for that
  // persona, bound before anything is said (foundingFacts.js `mintAtCreate`) — so the founding statements, the address and
  // the circle's "me" are the persona's from the first byte. The id is the create's answer; a failed create binds nothing.
  const asPersona = typeof state.persona === 'string' && state.persona && state.persona !== DEFAULT_PERSONA ? state.persona : null;
  try {
    const rules  = { ...buildRulesObjectFromState(state), ...(state.rulesExtra && typeof state.rulesExtra === 'object' ? state.rulesExtra : {}) };
    const result = await callSkill('pinboard', 'createGroupV2', {
      ...(state.groupId ? { groupId: state.groupId } : {}),
      ...(asPersona ? { personaId: asPersona } : {}),
      ...(state.idPrefix ? { idPrefix: state.idPrefix } : {}),
      ...(asPersona && state.relayUrl ? { relayUrl: state.relayUrl } : {}),
      name:                 state.name,
      rules,
      keyRotationMode:      state.keyRotationMode,
      rotationDays:         state.rotationDays,
      inviteExpiresInHours: state.inviteExpiresInHours,
      inviteMaxRedemptions: state.inviteMaxRedemptions,
      storagePolicy:        state.storagePolicy,
      ...(state.groupPodUri ? { groupPodUri: state.groupPodUri } : {}),
    });
    if (result?.error) throw new Error(result.error);
    state.groupId = result.groupId ?? state.groupId;
    // The founder's persona says what it discloses here — through the same seam the pair roster founds with.
    // AFTER the create, and never able to undo it: a release that does not land is reported on the result and
    // the next Mij share carries it. No seam (the programmatic creates: the help circle, the pair circles) or
    // "start minimally" means nothing is released, exactly as before this step existed.
    result.releaseShared = false;
    let released = Promise.resolve(false);
    if (typeof shareRelease === 'function' && typeof state.persona === 'string' && state.persona) {
      const persona = state.persona;
      released = withinMs(Promise.resolve().then(() => shareRelease(result.groupId, persona)), releaseTimeoutMs)
        .then(() => { result.releaseShared = true; return true; })
        .catch((err) => {
          if (typeof console !== 'undefined') console.warn(`[create] the founder's release did not land (the next Mij share carries it): ${err?.message ?? err}`);
          return false;
        });
    }
    // The founder's handle, when the identity step asked for one: set on their profile, which tells every roster
    // they are on — this new circle included. After the create, bounded; `named` is its outcome.
    let named = Promise.resolve(false);
    const handle = String(state.handle ?? '').trim();
    if (state.needsHandle && isValidName(handle)) {
      // named by the new circle, so a circle made AS a persona names the persona and never renames the default self
      named = withinMs(Promise.resolve().then(() => callSkill('pinboard', 'setMyHandle', { handle, groupId: result.groupId })), releaseTimeoutMs)
        .then((r) => !r?.error)
        .catch((err) => {
          if (typeof console !== 'undefined') console.warn(`[create] the founder's handle was not set (Me → handle sets it): ${err?.message ?? err}`);
          return false;
        });
    }
    return { result, state, released, named };
  } catch (err) {
    state.submitError = err?.message ?? String(err);
    state.submitting  = false;
    return { state, released: Promise.resolve(false), named: Promise.resolve(false) };
  }
}

/** Settle `p`, or reject once `ms` have passed — whichever comes first. The wizards' bound on post-create work. */
export function withinMs(p, ms) {
  let timer = null;
  const bound = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`no answer within ${ms} ms`)), ms); });
  return Promise.race([p, bound]).finally(() => clearTimeout(timer));
}
