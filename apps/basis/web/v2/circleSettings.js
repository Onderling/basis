/**
 * basis v2 — circle settings (web DOM renderer).
 *
 * Controlled render of the five policy axes over a `policy`
 * (`@onderling/circlePolicy`). Feature toggles + radio groups fire
 * `onChange(patch)`; the host merges + re-renders + persists via the
 * policy store. Pure render → unit-testable under happy-dom. Each enum
 * option carries a ⓘ button that toggles a "consequences" panel (board
 * 4A ⓘ,) sourced from `circle.settings.consequence.<opt>`;
 * the ⓘ only appears when a consequence string is actually translated.
 *
 * The circle's policy arrives from its admins on the governance lane and is applied (the policy lane), so there is
 * no incoming copy to reconcile by hand here — the γ.4 conflict resolver that did so had no source and is gone.
 */
import { CIRCLE_POLICY_ENUMS } from '../../src/v2/circlePolicy.js';
import { offeredFeatures } from '../../src/v2/circleTabs.js';
import { multiControlRows } from '../../src/v2/settingsMultiRows.js';
import { paintHeader, paintFold } from './uiParts.js';
import { renderThemeToggle } from './themeToggle.js';
// Phase 4 §9 — the settings-surface CONTROLS + the `enabledWhen` fold (route × capability).
import { resolveControlEnablement } from '../../src/v2/circleSettingsControls.js';
import { DEFAULT_CIRCLE_ORIGINS } from '../../src/v2/circleSources.js';   // S6.C — composable apps
import { circleAppsNarrowing } from '../../src/v2/circleCatalogueScope.js';   // one reading of policy.apps, both shells
// the manifest-driven settings form + the per-skill freedom matrix (rulings).
import { buildSettingsForm, buildCapabilityMatrix, capabilityTemplatePatch, FREEDOM_LEVELS, OPT_OUT_CONSEQUENCES } from '@onderling/app-manifest';
import { renderPairedDevices } from './pairedDevices.js';
// B · consent-card — REVIEWED recipe apply: load → show the consent card → Agree/Decline (no silent apply).
import { renderRecipeConsentCard } from './recipeConsentCard.js';
// D / consumer-switch — the settings header label is sourced from the
// manifest PAGE projection (`renderWeb(manifest).pages[].labelKey`) via t(),
// not a hardcoded tr('circle.settings.title') call.  Pure selector in shared src.
import { pageLabel } from '../../src/v2/pageProjection.js';
import { SETTINGS_ENUM_AXES } from '../../src/v2/circlePolicy.js';
import { circleSettingsPage } from '../../src/v2/circleSettingsLayout.js';   // the page's groups and order, declared once
import { circleOwnRows, circleOwnParts, circleOwnFoldLabel, circleOwnRowLabel, CIRCLE_OWN_HEADING_KEY } from '../../src/v2/circleOwnSettings.js';
import { translatorOr } from '../../src/locales/translatorOr.js';
import { capabilityLabel } from '../../src/v2/capabilityLabel.js';   // a capability as a person reads it, one lookup
import { basisManifest } from '../../src/index.js';
import { circleSettingsSearch } from '../../src/v2/settingsSearch.js';   // "Find a setting" inside a circle's settings
import { settingsSearchField, markSettingsFound } from './settingsSearchField.js';

// 5.9a — `view` is the per-circle default-pane axis ('chat' / 'screen' —
// 'cross-stream' retired with the Stream view, batch 5); an admin picks which surface
// a member lands on when they open the circle.  Listed first so it stays
// the most prominent setting.
// Exported so the locale-coverage fitness guard (test/v2/circleLocaleCoverage.test.js)
// asserts every rendered axis + its options resolve — no raw i18n keys reach a surface.
// `sharePosture` sits right after `storagePosture`: both are the circle's
// content-boundary axes (at-rest vs. shared-out). It reuses the SAME generic
// radio/consequence renderer below — no bespoke control (see CIRCLE_POLICY_ENUMS.sharePosture).
//
// The LIST now lives in shared src (`SETTINGS_ENUM_AXES`) because this copy and the mobile one had already
// drifted — mobile was missing storagePosture + sharePosture, so a mobile admin could not set either.
// Re-exported under the old name so existing importers (the locale-coverage fitness guard) are unaffected.
export { SETTINGS_ENUM_AXES as ENUM_AXES } from '../../src/v2/circlePolicy.js';

/**
 * @param {HTMLElement} container
 * @param {object} args
 * @param {object} args.policy
 * @param {Function} args.t
 * @param {Function} [args.onChange]
 * @param {Function} [args.onBack]
 * @param {Function} [args.onSave]
 * @param {string} [args.saveLabel]
 * @param {string} [args.pendingNote]  what waits on a decision: painted in view, after "Advanced"
 * @param {string} [args.storageNote]  the storage tier's answer: painted with the pod choice
 */
export function renderCircleSettings(container, {
  policy, t, onChange, onBack, backPlace = '', onSave, saveLabel, pendingNote = null, storageNote = null, saveControl = null, proposalAnswer = null,
  // Display theme — surfaced HERE as well as in "Mijn gegevens", where nobody looked for it (2026-07-22
  // demo feedback). Same shared renderer, so the two can't drift; absent deps ⇒ the block is simply omitted.
  themePref, onSetTheme,
  onGuidedSetup,   // Theme B — open the guided-setup chatbot (pre-fills these fields)
  // B #64 — apply an AUTHORED REMOTE recipe (URL/JSON) as this circle's active policy. Host wires the
  // async load+apply (shared `loadAndApplyRecipe`); the shell only collects the source + shows a status.
  onApplyRecipe,
  // B · consent-card — REVIEW seam (shared `loadRecipeForReview`): (source) => { ok, model, recipe } | { ok:false, message }.
  // When wired, applying a recipe first shows the consent card; onApplyRecipe(source, { declinedKeys, recipe, model })
  // is called only on Agree, with the user's declined optional caps.
  onReviewRecipe,
  // the merged manifest sources; when present, render the manifest-driven settings form
  // the per-skill freedom matrix (rulings). Absent ⇒ those sections don't render (older callers).
  sources = [],
  // OBJ-2 — paired devices (no-pod sync). Host wires these when household sync is available.
  householdSelfAddr = null,
  householdPeers = [],
  onAddHouseholdPeer,
  onRemoveHouseholdPeer,
  // D / consumer-switch — the projected PAGE surface for this settings
  // op (`renderWeb(manifest).pages[]` entry, selected via pageForOp).  When
  // present, the header label is derived from `page.labelKey` via t,
  // making this a genuine runtime consumer of the manifest projection.  Absent
  // (older callers / tests) ⇒ the header falls back to tr('circle.settings.title')
  // bit-for-bit, so nothing regresses.
  settingsPage = null,
  // Phase 4 §9 — the manifest `settings` op controls (transport-mode · relay endpoint ·
  // private-DM) + the device transport state the `enabledWhen` fold reads. Absent (older
  // callers / tests) ⇒ the Connection section doesn't render (nothing regresses). Device-scoped
  // controls dispatch through `onControl(opId, args)`; the circle-policy toggle emits like the rest.
  controls = [],
  transport = null,
  onControl,
  // the person's own part of this circle's settings (circleOwnSettings.js): their override, and the save of one row,
  // at once and apart from the circle's own save. Absent: the section is not painted.
  ownOverride = null,
  onSetOwn,
  // the folds of the own part the person opened (app names): the host keeps it, so a repaint after a switch keeps them open
  ownOpenFolds = null,
} = {}) {
  const tr = translatorOr(t, 'circleSettings.js');
  const emit = (patch) => { if (typeof onChange === 'function') onChange(patch); };
  container.innerHTML = '';
  container.classList.add('circle-settings');

  // the page header (the shared part): "‹ <the circle>" on its own line above the title. The host names the place it
  // returns to (the circle). The title comes from the manifest projection: the settings op's `surfaces.page.labelKey`,
  // projected by renderWeb, resolved through t; else the raw page.title, else tr('circle.settings.title').
  container.appendChild(paintHeader({
    back: typeof onBack === 'function' ? { label: backPlace, onBack } : null,
    title: pageLabel(settingsPage, tr, tr('circle.settings.title')),
  }, { hooks: { back: 'circle-settings__back', title: 'circle-settings__title' } }));

  // "Find a setting": this circle's declared controls (the shared `circleSettingsSearch`); a result brings its row into
  // view and marks it, opening "Advanced" first when the row is folded there
  const finder = settingsSearchField({
    tr,
    search: (q) => (controls.length ? circleSettingsSearch(basisManifest, q, { t: tr }) : null),
    onChoose: (r) => {
      finder.field.value = '';
      finder.field.dispatchEvent(new Event('input'));
      if (r.folded) advanced.open = true;
      markSettingsFound(container.querySelector(`[data-control="${r.id}"]`));
    },
  });
  if (Array.isArray(controls) && controls.length) container.append(finder.field, finder.results);

  // Theme B — a chat-guided setup that walks you through the basics, then hands
  // off to these toggles (pre-filled). Opt-in; the manual form below always works.
  if (typeof onGuidedSetup === 'function') {
    const guided = document.createElement('button');
    guided.type = 'button';
    guided.className = 'circle-settings__guided';
    guided.textContent = tr('circle.guided.button');
    guided.addEventListener('click', () => onGuidedSetup());
    container.appendChild(guided);
  }

  // Each section is built here and kept by its id; the page then paints them in the groups and order of the one
  // shared layout (circleSettingsLayout.js): what this circle has, the own part, then the closed "Advanced" with its
  // four groups, before the save. Nothing here decides an order.
  const parts = new Map();
  const place = (id, el) => { el.dataset.section = id; parts.set(id, el); };
  const advanced = document.createElement('details');
  advanced.className = 'circle-settings__advanced';
  const advancedSummary = document.createElement('summary');
  advancedSummary.className = 'circle-settings__advanced-summary';
  advancedSummary.textContent = tr('circle.settings.advanced');
  advanced.appendChild(advancedSummary);

  // B #64 + consent-card — apply an authored remote recipe. Opt-in; the manual form still works.
  // When `onReviewRecipe` is wired (production), applying a recipe is a REVIEWED action: load → show the
  // consent card (what it would enable + opt-out checkboxes) → on Agree apply, on Decline nothing. A caller
  // that wires ONLY `onApplyRecipe` (no review seam) keeps the older immediate-apply behaviour.
  if (typeof onReviewRecipe === 'function' || typeof onApplyRecipe === 'function') {
    const sec = section(tr('circle.recipeApply.heading'));
    sec.classList.add('circle-settings__recipe');
    const input = document.createElement('textarea');
    input.className = 'circle-settings__recipe-source';
    input.dataset.role = 'recipe-source';
    input.rows = 2;
    input.placeholder = tr('circle.recipeApply.placeholder');
    const status = document.createElement('div');
    status.className = 'circle-settings__recipe-status';
    status.dataset.role = 'recipe-status';
    const apply = document.createElement('button');
    apply.type = 'button';
    apply.className = 'cc-btn cc-btn--quiet circle-settings__recipe-apply';
    apply.textContent = tr('circle.recipeApply.apply');
    apply.addEventListener('click', async () => {
      const src = (input.value || '').trim();
      if (!src) return;
      apply.disabled = true;
      status.textContent = '';
      try {
        if (typeof onReviewRecipe === 'function') {
          // REVIEWED path: load + build the review model, then show the consent card. Nothing is applied
          // until the user Agrees; Agree flows through the host's onApplyRecipe with the declined opt-outs.
          const res = await onReviewRecipe(src);
          if (!res || res.ok === false || !res.model) {
            status.textContent = (res && typeof res.message === 'string' && res.message) || tr('circle.recipeApply.error');
          } else {
            renderRecipeConsentCard(res.model, {
              t: tr,
              onDecline: () => { status.textContent = tr('circle.recipeConsent.declined'); },
              onAgree: async ({ declinedKeys }) => {
                apply.disabled = true;
                try {
                  const msg = await onApplyRecipe(src, { declinedKeys, recipe: res.recipe, model: res.model });
                  if (typeof msg === 'string' && msg) status.textContent = msg;
                } catch { status.textContent = tr('circle.recipeApply.error'); }
                finally { apply.disabled = false; }
              },
            });
          }
        } else {
          // Fallback (older callers): immediate apply, no review card.
          const msg = await onApplyRecipe(src);
          if (typeof msg === 'string' && msg) status.textContent = msg;
        }
      } catch { status.textContent = tr('circle.recipeApply.error'); }
      finally { apply.disabled = false; }
    });
    sec.append(input, apply, status);
    place('recipeApply', sec);
  }

  // Axis 1 — features (toggles); the group's label ("What this circle has") is its heading
  const featSection = section(null);
  for (const f of offeredFeatures()) {   // only features that have a surface — never offer what doesn't work
    const row = document.createElement('label');
    row.className = 'circle-settings__feature';
    const box = document.createElement('input');
    box.type = 'checkbox';   // sets: policy:features — the circle's feature, an admin's statement
    box.checked = !!policy?.features?.[f];
    box.dataset.feature = f;
    box.addEventListener('change', () => emit({ features: { [f]: box.checked } }));
    const span = document.createElement('span');
    span.textContent = tr(`circle.settings.feat.${f}`);
    row.append(box, span);
    featSection.appendChild(row);
  }
  place('features', featSection);

  // THE PERSON'S OWN PART: their switches for this circle (circleOwnSettings.js), saved at once by `onSetOwn` (not by
  // the circle's save below, which an admin's or a vote's settings take)
  if (typeof onSetOwn === 'function') {
    const ownSec = section(tr(CIRCLE_OWN_HEADING_KEY));
    const ownRow = (r) => {
      const nodes = [];
      const row = document.createElement('label');
      row.className = 'circle-settings__feature circle-settings__own';
      const box = document.createElement('input');
      box.type = 'checkbox';   // sets: store:member-override — the person's own choice for this circle
      box.checked = r.on;
      box.dataset.own = r.key;
      box.addEventListener('change', () => onSetOwn(r.key, box.checked));
      const words = document.createElement('span');
      words.textContent = circleOwnRowLabel(r, tr);
      row.append(box, words);
      nodes.push(row);
      if (r.hintKey) {
        const hint = document.createElement('p');
        hint.className = 'circle-settings__hint';
        hint.textContent = tr(r.hintKey);
        nodes.push(hint);
      }
      return nodes;
    };
    for (const part of circleOwnParts(circleOwnRows(ownOverride, { policy, sources }))) {
      if (part.kind === 'head') {
        const head = document.createElement('h4');
        head.className = 'circle-settings__own-group';
        head.textContent = tr(part.key);
        ownSec.appendChild(head);
      } else if (part.kind === 'row') {
        ownSec.append(...ownRow(part.row));
      } else {
        ownSec.appendChild(paintFold({
          label: circleOwnFoldLabel(part, tr),
          open: !!ownOpenFolds?.has(part.app),
          onToggle: (open) => { if (ownOpenFolds) { if (open) ownOpenFolds.add(part.app); else ownOpenFolds.delete(part.app); } },
          children: part.rows.flatMap(ownRow),
          testId: `own-fold-${part.app}`,
        }));
      }
    }
    place('own', ownSec);
  }

  // S6.C deep — Apps: which whole apps this circle composes into the bot's tools +
  // slash-suggest (circleAppsNarrowing): unset = all checked; unchecking narrows; all unchecked = none.
  const appsSection = section(tr('circle.settings.apps'));
  const narrowed = circleAppsNarrowing(policy);
  const enabledApps = narrowed ? new Set(narrowed) : null;
  for (const app of DEFAULT_CIRCLE_ORIGINS) {
    const row = document.createElement('label');
    row.className = 'circle-settings__app';
    const box = document.createElement('input');
    box.type = 'checkbox';   // sets: policy:apps — the circle's apps, an admin's statement
    box.checked = enabledApps ? enabledApps.has(app) : true;   // unset → all composed
    box.dataset.app = app;
    box.addEventListener('change', () => {
      const apps = [...appsSection.querySelectorAll('input[data-app]')]
        .filter((b) => b.checked).map((b) => b.dataset.app);
      emit({ apps });
    });
    const span = document.createElement('span');
    span.textContent = tr(`circle.settings.app.${app}`);
    row.append(box, span);
    appsSection.appendChild(row);
  }
  place('apps', appsSection);

  // Axes 2-5 — single-choice radio groups
  for (const axis of SETTINGS_ENUM_AXES) {
    const sec = section(tr(`circle.settings.${axis}`));
    sec.classList.add('circle-settings__axis');
    sec.dataset.axis = axis;
    for (const opt of CIRCLE_POLICY_ENUMS[axis]) {
      const row = document.createElement('div');
      row.className = 'circle-settings__opt-row';

      const label = document.createElement('label');
      label.className = 'circle-settings__opt';
      const radio = document.createElement('input');
      radio.type = 'radio';
      radio.name = axis;
      radio.value = opt;
      radio.checked = policy?.[axis] === opt;
      radio.addEventListener('change', () => { if (radio.checked) emit({ [axis]: opt }); });
      const span = document.createElement('span');
      span.textContent = tr(`circle.settings.opt.${opt}`);
      label.append(radio, span);
      row.appendChild(label);

      addConsequence(row, tr, opt);
      sec.appendChild(row);
    }
    place(`axis:${axis}`, sec);
  }

  // WHO DECIDES a settings change (the decision-kind unification): the picker writes the ONE
  // decision table (`governance.changePolicy`) — the old consensus boolean asked exactly this
  // question and is retired from the policy shape.
  const consSec = section(tr('circle.settings.consensus'));
  consSec.classList.add('circle-settings__consensus');
  const whoLbl = document.createElement('div');
  whoLbl.className = 'circle-settings__control-label';
  whoLbl.textContent = tr('circle.settings.whoDecides');
  consSec.appendChild(whoLbl);
  const current = policy?.governance?.changePolicy ?? 'any-admin';
  for (const cls of ['any-admin', 'admin-quorum', 'member-vote']) {
    const orow = document.createElement('label');
    orow.className = 'circle-settings__control-opt';
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'ctl-who-decides';
    radio.value = cls;
    radio.checked = current === cls;
    radio.dataset.field = 'whoDecides';
    radio.addEventListener('change', () => {
      if (radio.checked) emit({ governance: { ...(policy?.governance ?? {}), changePolicy: cls } });
    });
    const span = document.createElement('span');
    span.textContent = tr(`circle.settings.whoDecides_opt.${cls}`);
    orow.append(radio, span);
    consSec.appendChild(orow);
  }
  place('consensus', consSec);

  // Phase 4 §9 — the Connection & transport controls (manifest-declared). Rendered only when
  // the host wires them; the `enabledWhen` fold greys out incompatible options (route × capability).
  if (Array.isArray(controls) && controls.length) {
    // one section per control, each placed by the layout in its own group (private chat with what the circle has,
    // the device's under "This device"); enablement is read over all of them at once
    const enable = resolveControlEnablement(controls, { policy, transport });
    for (const ctl of controls) place(`control:${ctl.id}`, renderConnectionControls({ controls: [ctl], enable, policy, transport, tr, emit, onControl }));
  }

  // manifest-driven per-app SETTINGS form. Values live in policy.settings keyed
  // "<app>.<key>"; emit writes them back. Only apps that declare circle-scope settings render a block.
  if (Array.isArray(sources) && sources.length) {
    const forms = sources
      .map((s) => ({ app: s?.manifest?.app, fields: buildSettingsForm(s?.manifest, { scope: 'circle', values: settingValuesForApp(policy, s?.manifest?.app) }) }))
      .filter((f) => f.app && f.fields.length);
    const appSettings = renderSettingsSection({ forms, tr, emit });
    if (appSettings) place('appSettings', appSettings);

    // the per-skill FREEDOM matrix over the (verb×noun) capabilities of the enabled
    // apps, merged with the admin freedom template (policy.capabilities). This is what the gate enforces.
    const enabledApps = circleAppsNarrowing(policy);
    const matrix = buildCapabilityMatrix(sources, { enabledApps, template: policy?.capabilities || {} });
    const caps = renderCapabilitiesSection({ matrix, template: policy?.capabilities || {}, tr, emit });
    if (caps) place('capabilities', caps);
  }

  // OBJ-2 — paired devices (no-pod sync). Shown only when the host wires it (household
  // sync available for this circle): this device's address + add/remove peers by address.
  if (householdSelfAddr && typeof onAddHouseholdPeer === 'function') {
    const pairedSec = section(tr('circle.pairedDevices.title'));
    pairedSec.classList.add('circle-settings__paired');
    const mount = document.createElement('div');
    renderPairedDevices(mount, {
      selfAddr: householdSelfAddr,
      peers:    householdPeers,
      t:        tr,
      onAdd:    onAddHouseholdPeer,
      onRemove: onRemoveHouseholdPeer,
    });
    pairedSec.appendChild(mount);
    place('pairedDevices', pairedSec);
  }

  // the storage note stands with the pod choice (its group, "Where the data lives")
  if (storageNote) {
    const noteEl = document.createElement('div');
    noteEl.className = 'circle-settings__note circle-settings__storage-note';
    noteEl.textContent = storageNote;
    place('storageNote', noteEl);
    advanced.open = true;   // it stands inside "Advanced": a note the person must read opens it
  }

  // THE PAGE, in the layout's order: each group under its label, "Advanced" folded (only when something is in it)
  const groupEl = (g, parent) => {
    const wrap = document.createElement('div');
    wrap.className = 'circle-settings__group';
    wrap.dataset.group = g.id;
    if (g.labelKey) {
      const h = document.createElement('h3');
      h.className = 'circle-settings__group-title';
      h.textContent = tr(g.labelKey);
      wrap.appendChild(h);
    }
    if (g.lineKey) {
      const line = document.createElement('p');
      line.className = 'circle-settings__hint circle-settings__group-line';
      line.textContent = tr(g.lineKey);
      wrap.appendChild(line);
    }
    for (const id of g.sections) wrap.appendChild(parts.get(id));
    parent.appendChild(wrap);
  };
  for (const g of circleSettingsPage((id) => parts.has(id))) {
    if (Array.isArray(g.groups)) {
      for (const sub of g.groups) groupEl(sub, advanced);
      container.appendChild(advanced);
    } else groupEl(g, container);
  }

  // what is waiting on a decision: in view, after the fold (the "pending" note)
  if (pendingNote) {
    const noteEl = document.createElement('div');
    noteEl.className = 'circle-settings__note circle-settings__pending-note';
    noteEl.textContent = pendingNote;
    container.appendChild(noteEl);
  }

  // an open proposal this admin has not answered: what it changes, and take it over or turn it down
  if (proposalAnswer) {
    const box = document.createElement('div');
    box.className = 'circle-settings__proposal';
    const text = document.createElement('p');
    text.className = 'circle-settings__proposal-text';
    text.textContent = proposalAnswer.text;
    box.appendChild(text);
    for (const [choice, key, fn] of [['yes', 'circle.settings.proposal_accept', proposalAnswer.onAccept], ['no', 'circle.settings.proposal_decline', proposalAnswer.onDecline]]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `cc-btn cc-btn--quiet circle-settings__proposal-${choice}`;
      b.dataset.choice = choice;
      b.textContent = tr(key);
      b.addEventListener('click', () => { b.disabled = true; fn?.(); });
      box.appendChild(b);
    }
    container.appendChild(box);
  }

  const save = document.createElement('button');
  save.type = 'button';
  save.className = 'circle-settings__save';
  save.textContent = saveLabel || tr('circle.settings.save');
  if (saveControl?.propose) save.dataset.propose = 'true';
  // The policy is the admins': a member's Save is a proposal (its label says so, `saveControl.propose`); a viewer the
  // roster does not know yet sees it greyed, with why — the fields stay readable.
  if (saveControl?.disabled) {
    save.disabled = true;
    if (saveControl.reasonKey) save.title = tr(saveControl.reasonKey);
  }
  save.addEventListener('click', () => { if (!saveControl?.disabled && typeof onSave === 'function') onSave(); });
  container.appendChild(save);
  if (saveControl?.disabled && saveControl.reasonKey) {
    const why = document.createElement('p');
    why.className = 'circle-settings__save-reason';
    why.textContent = tr(saveControl.reasonKey);
    container.appendChild(why);
  }

  // Per-DEVICE display preference — after the save button on purpose: it is not part of the policy document
  // and applies instantly, so it must not read as something the Save button commits.
  appendThemeSection(container, { tr, themePref, onSetTheme });

  return container;
}

/**
 * Append a ⓘ toggle + collapsed consequence panel to an option row, but
 * only when `circle.settings.consequence.<opt>` resolves to real copy
 * (t() echoes the key on a miss → no ⓘ for options without guidance).
 */
function addConsequence(row, tr, opt) {
  const key = `circle.settings.consequence.${opt}`;
  const text = tr(key);
  if (!text || text === key) return;

  const info = document.createElement('button');
  info.type = 'button';
  info.className = 'circle-settings__info';
  info.dataset.opt = opt;
  info.setAttribute('aria-expanded', 'false');
  info.setAttribute('aria-label', tr('circle.settings.consequence_aria'));
  info.textContent = 'ⓘ';

  const panel = document.createElement('div');
  panel.className = 'circle-settings__consequence';
  panel.dataset.opt = opt;
  panel.hidden = true;
  panel.textContent = text;

  info.addEventListener('click', () => {
    panel.hidden = !panel.hidden;
    info.setAttribute('aria-expanded', String(!panel.hidden));
  });

  row.append(info, panel);
}

/** A section; `title` null for one whose group's label is its heading. */
function section(title) {
  const sec = document.createElement('section');
  sec.className = 'circle-settings__section';
  if (title == null) return sec;
  const h = document.createElement('h3');
  h.className = 'circle-settings__section-title';
  h.textContent = title;
  sec.appendChild(h);
  return sec;
}

/**
 * Phase 4 §9 — render the manifest `settings` controls (transport-mode · relay endpoint ·
 * private-DM) under one "Connection & transport" section. The `enabledWhen` fold
 * (`resolveControlEnablement`, reusing C9's data-policy) decides which controls/options grey
 * out per the §7 route × capability matrix — pod-only greys the private-DM toggle; a relay-less
 * route greys the relay/both transport options. Device-scoped controls dispatch through
 * `onControl(opId, args)`; the circle-policy toggle emits like the rest of the panel.
 */
function renderConnectionControls({ controls, enable = null, policy, transport, tr, emit, onControl }) {
  enable = enable ?? resolveControlEnablement(controls, { policy, transport });
  const dispatch = typeof onControl === 'function' ? onControl : () => {};
  const sec = section(null);
  sec.classList.add('circle-settings__connection');

  for (const ctl of controls) {
    const state = enable[ctl.id] || { enabled: true };
    const row = document.createElement('div');
    row.className = 'circle-settings__control';
    row.dataset.control = ctl.id;
    if (!state.enabled) row.dataset.disabled = 'true';

    if (ctl.kind === 'choice') {
      const lab = document.createElement('div');
      lab.className = 'circle-settings__control-label';
      lab.textContent = tr(ctl.labelKey);
      row.appendChild(lab);
      const current = transport && transport.mode ? transport.mode : (ctl.of && ctl.of[0]);
      for (const opt of (ctl.of || [])) {
        const optState = (state.options && state.options[opt]) || { enabled: true };
        const orow = document.createElement('label');
        orow.className = 'circle-settings__control-opt';
        const radio = document.createElement('input');
        radio.type = 'radio';
        radio.name = `ctl-${ctl.id}`;
        radio.value = opt;
        radio.checked = current === opt;
        radio.disabled = !state.enabled || !optState.enabled;
        if (radio.disabled) orow.dataset.disabled = 'true';
        radio.addEventListener('change', () => { if (radio.checked) dispatch(ctl.opId, { [ctl.arg]: opt }); });
        const span = document.createElement('span');
        span.textContent = ctl.optLabelPrefix ? tr(`${ctl.optLabelPrefix}.${opt}`) : opt;
        orow.append(radio, span);
        row.appendChild(orow);
      }
    } else if (ctl.kind === 'multi') {
      // Decision 3's admin control. The rows come from the shared model, so web and mobile cannot offer
      // different kinds or compute a different next list; the shell adds markup and persists what it was
      // handed (invariants #1/#2).
      const lab = document.createElement('div');
      lab.className = 'circle-settings__control-label';
      lab.textContent = tr(ctl.labelKey);
      row.appendChild(lab);
      for (const r of multiControlRows(ctl, policy)) {
        const orow = document.createElement('label');
        orow.className = 'circle-settings__control-opt';
        const box = document.createElement('input');
        box.type = 'checkbox';   // sets: policy:* — the control's declared policy field
        box.dataset.kind = r.kind;
        box.checked = r.on;
        box.disabled = !state.enabled;
        box.addEventListener('change', () => emit({ [ctl.policyField]: r.next }));
        const span = document.createElement('span');
        span.textContent = tr(r.labelKey);
        orow.append(box, span);
        row.appendChild(orow);
      }
      // its hint comes from the shared tail below, like every control's (painting it here too said it twice)
    } else if (ctl.kind === 'text') {
      const lab = document.createElement('label');
      lab.className = 'circle-settings__control-label';
      lab.textContent = tr(ctl.labelKey);
      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'circle-settings__control-input';
      input.dataset.role = 'control-input';
      input.placeholder = tr('circle.settings.relayEndpoint_placeholder');
      input.value = (transport && typeof transport.relayUrl === 'string') ? transport.relayUrl : '';
      input.disabled = !state.enabled;
      const apply = document.createElement('button');
      apply.type = 'button';
      apply.className = 'cc-btn cc-btn--quiet circle-settings__control-apply';
      apply.textContent = tr('circle.settings.relayEndpoint_apply');
      apply.disabled = !state.enabled;
      apply.addEventListener('click', () => dispatch(ctl.opId, { [ctl.arg]: input.value.trim() }));
      const clear = document.createElement('button');
      clear.type = 'button';
      clear.className = 'cc-btn cc-btn--quiet circle-settings__control-clear';
      clear.textContent = tr('circle.settings.relayEndpoint_clear');
      clear.disabled = !state.enabled;
      clear.addEventListener('click', () => { input.value = ''; dispatch(ctl.opId, { clear: true }); });
      row.append(lab, input, apply, clear);
    } else if (ctl.kind === 'toggle' && ctl.scope === 'device') {
      // Device-scoped toggle (wake-nudges): state lives on the DEVICE (`transport`), dispatches its
      // op via onControl — never a circle-policy emit. Off-by-default; the shell reports the truth.
      const wrap = document.createElement('label');
      wrap.className = 'circle-settings__control-toggle';
      const box = document.createElement('input');
      box.type = 'checkbox';   // sets: op:* — the control's declared op
      box.dataset.control = ctl.id;
      box.checked = !!(transport && ctl.stateKey && transport[ctl.stateKey]);
      box.disabled = !state.enabled;
      box.addEventListener('change', () => dispatch(ctl.opId, { [ctl.arg]: box.checked }));
      const span = document.createElement('span');
      span.textContent = tr(ctl.labelKey);
      wrap.append(box, span);
      row.appendChild(wrap);
      if (!state.enabled && (state.hintKey || ctl.disabledHintKey)) {
        const why = document.createElement('div');
        why.className = 'circle-settings__control-why';
        why.textContent = tr(state.hintKey || ctl.disabledHintKey);   // the gate's own why first (circleSettingsControls.js)
        row.appendChild(why);
      }
    } else {   // toggle → a circle-policy field (emit), route-gated by enabledWhen.
      const wrap = document.createElement('label');
      wrap.className = 'circle-settings__control-toggle';
      const box = document.createElement('input');
      box.type = 'checkbox';   // sets: policy:* — the control's declared policy field
      box.dataset.field = ctl.policyField;
      box.checked = !!(policy && policy[ctl.policyField]);
      box.disabled = !state.enabled;
      box.addEventListener('change', () => emit({ [ctl.policyField]: box.checked }));
      const span = document.createElement('span');
      span.textContent = tr(ctl.labelKey);
      wrap.append(box, span);
      row.appendChild(wrap);
      // When route-disabled, surface WHY (the §7 rule) instead of a silent grey checkbox.
      if (!state.enabled && (state.hintKey || ctl.disabledHintKey)) {
        const why = document.createElement('div');
        why.className = 'circle-settings__control-why';
        why.textContent = tr(state.hintKey || ctl.disabledHintKey);   // the gate's own why first (circleSettingsControls.js)
        row.appendChild(why);
      }
    }

    if (ctl.hintKey) {
      const hint = document.createElement('div');
      hint.className = 'circle-settings__control-hint';
      // e.g. that turning a conversation kind off hides rather than deletes — people will not assume it unless told
      hint.textContent = tr(ctl.hintKey);
      row.appendChild(hint);
    }
    sec.appendChild(row);
  }
  return sec;
}

/** The `policy.settings` values for one app: entries keyed "<app>.<key>" → `{ key: value }`. */
function settingValuesForApp(policy, app) {
  const out = {};
  const all = (policy && typeof policy.settings === 'object' && policy.settings) || {};
  const prefix = `${app}.`;
  for (const [k, v] of Object.entries(all)) if (k.startsWith(prefix)) out[k.slice(prefix.length)] = v;
  return out;
}

/** render the manifest-driven per-app settings form; emit `{settings:{"<app>.<key>":v}}`. */
function renderSettingsSection({ forms, tr, emit }) {
  if (!forms.length) return null;
  const sec = section(tr('circle.settings.appSettings'));
  sec.classList.add('circle-settings__app-settings');
  for (const { app, fields } of forms) {
    const appHead = document.createElement('h4');
    appHead.className = 'circle-settings__subhead';
    appHead.textContent = tr(`circle.settings.app.${app}`, { defaultValue: app });
    sec.appendChild(appHead);
    for (const f of fields) {
      const key = `${app}.${f.key}`;
      const row = document.createElement('label');
      row.className = 'circle-settings__setting';
      row.dataset.setting = key;
      const span = document.createElement('span');
      span.textContent = f.label + (f.required ? ' *' : '');
      let input;
      if (f.control === 'toggle') {
        input = document.createElement('input'); input.type = 'checkbox'; input.checked = !!f.value;   // sets: policy:settings — an app's declared circle setting
        input.addEventListener('change', () => emit({ settings: { [key]: input.checked } }));
      } else if (f.control === 'choice') {
        input = document.createElement('select');
        for (const c of (f.choices || [])) { const o = document.createElement('option'); o.value = c; o.textContent = c; o.selected = f.value === c; input.appendChild(o); }
        input.addEventListener('change', () => emit({ settings: { [key]: input.value } }));
      } else if (f.control === 'number') {
        input = document.createElement('input'); input.type = 'number'; input.value = f.value ?? '';
        input.addEventListener('change', () => emit({ settings: { [key]: input.value === '' ? undefined : Number(input.value) } }));
      } else {   // text | member
        input = document.createElement('input'); input.type = 'text'; input.value = f.value ?? '';
        input.addEventListener('change', () => emit({ settings: { [key]: input.value } }));
      }
      input.dataset.role = 'setting-input';
      if (f.hint) input.title = f.hint;
      row.append(span, input);
      sec.appendChild(row);
    }
  }
  return sec;
}

/**
 * the per-skill FREEDOM matrix. Per capability: an `enabled` toggle, a
 * required/optional freedom select (locked to optional on a privacy-floor row), and an opt-out
 * consequence select (greyed/hidden/limited). Each change emits the FULL row under its key so the
 * stored template is self-contained.
 */
function renderCapabilitiesSection({ matrix, template = {}, tr, emit }) {
  if (!matrix.length) return null;
  const sec = section(tr('circle.settings.capabilities'));
  sec.classList.add('circle-settings__capabilities');

  const byApp = new Map();
  for (const row of matrix) { if (!byApp.has(row.app)) byApp.set(row.app, []); byApp.get(row.app).push(row); }

  for (const [app, rows] of byApp) {
    const appHead = document.createElement('h4');
    appHead.className = 'circle-settings__subhead';
    appHead.textContent = tr(`circle.settings.app.${app}`, { defaultValue: app });
    sec.appendChild(appHead);

    for (const row of rows) {
      const el = document.createElement('div');
      el.className = 'circle-settings__cap-row';
      el.dataset.cap = row.key;
      // only the field the admin changed, over the template's own entry (never a resolved freedom it did not touch)
      const write = (change) => emit(capabilityTemplatePatch(template, row.key, change));

      const enWrap = document.createElement('label');
      const en = document.createElement('input');
      en.type = 'checkbox'; en.checked = row.enabled; en.dataset.role = 'enabled';   // sets: policy:capabilities — a capability the circle allows
      en.addEventListener('change', () => write({ enabled: en.checked }));
      const enSpan = document.createElement('span');
      enSpan.textContent = capabilityLabel(tr, row);
      enWrap.append(en, enSpan);
      el.appendChild(enWrap);

      const freeSel = document.createElement('select');
      freeSel.dataset.role = 'freedom';
      freeSel.disabled = row.privacyFloor || !row.enabled;   // floor → always optional; disabled cap → n/a
      for (const lvl of FREEDOM_LEVELS) { const o = document.createElement('option'); o.value = lvl; o.textContent = tr(`circle.settings.freedom.${lvl}`); o.selected = row.freedom === lvl; freeSel.appendChild(o); }
      freeSel.addEventListener('change', () => write({ freedom: freeSel.value }));
      el.appendChild(freeSel);

      const consSel = document.createElement('select');
      consSel.dataset.role = 'consequence';
      consSel.disabled = !row.enabled || row.freedom === 'required';   // consequence only bites when opt-outable
      for (const c of OPT_OUT_CONSEQUENCES) { const o = document.createElement('option'); o.value = c; o.textContent = tr(`circle.settings.consequence_opt.${c}`); o.selected = row.consequence === c; consSel.appendChild(o); }
      consSel.addEventListener('change', () => write({ consequence: consSel.value }));
      el.appendChild(consSel);

      if (row.privacyFloor) {
        const floor = document.createElement('span');
        floor.className = 'circle-settings__cap-floor';
        floor.textContent = tr('circle.settings.privacyFloor');
        el.appendChild(floor);
      }
      sec.appendChild(el);
    }
  }
  return sec;
}

/**
 * Display theme (systeem / licht / donker) — a per-DEVICE preference, so it sits apart from the circle's
 * policy fields above and is never part of the saved policy document. Rendered through the shared
 * `renderThemeToggle`, identical to the one in "Mijn gegevens".
 */
function appendThemeSection(container, { tr, themePref, onSetTheme }) {
  if (typeof onSetTheme !== 'function') return;
  const sec = document.createElement('section');
  sec.className = 'circle-settings__section circle-settings__section--theme';
  const h = document.createElement('h3');
  h.className = 'circle-settings__section-title';
  h.textContent = tr('circle.mydata.theme');
  sec.appendChild(h);
  const hint = document.createElement('p');
  hint.className = 'circle-settings__hint';
  hint.textContent = tr('circle.settings.theme_hint');
  sec.appendChild(hint);
  renderThemeToggle(sec, { themePref, onSetTheme, t: tr });
  container.appendChild(sec);
}
