/**
 * basis v2 — personal circle override (web DOM renderer).
 *
 * What is left of the calling member's own deviations from a circle's defaults that is not a row of the circle's
 * settings (circleOwnSettings.js): chat off (also the launcher's mute). Controlled render over a `memberOverride`
 * (`@onderling/circlePolicy`); toggles fire `onChange(patch)`; the host merges + re-renders + persists.
 *
 * also the member's capability OPT-OUTS: given the circle's admin `policy` + the merged
 * manifest `sources`, list the OPT-OUTABLE capabilities (admin freedom 'optional' or a privacy floor)
 * and let the member decline them. Declining writes `capabilityOptOuts`; the same gate then refuses them.
 */
import { buildCapabilityMatrix } from '@onderling/app-manifest';
import { translatorOr } from '../../src/locales/translatorOr.js';
import { capabilityLabel } from '../../src/v2/capabilityLabel.js';   // a capability as a person reads it, one lookup

const TOP_TOGGLES = ['chatOff'];

export function renderCircleOverride(container, { override, t, onChange, onBack, backLabel = '', onSave, sources = [], policy = {} } = {}) {
  const tr = translatorOr(t, 'circleOverride.js');
  const emit = (patch) => { if (typeof onChange === 'function') onChange(patch); };
  container.innerHTML = '';
  container.classList.add('circle-override');

  const back = document.createElement('button');
  back.type = 'button';
  back.className = 'cc-btn cc-btn--quiet circle-override__back';
  back.textContent = backLabel;   // the host names the place it returns to (the circle: backToCircle)
  back.addEventListener('click', () => { if (typeof onBack === 'function') onBack(); });
  container.appendChild(back);

  const head = document.createElement('h2');
  head.className = 'circle-override__title';
  head.textContent = tr('circle.override.title');
  container.appendChild(head);

  for (const key of TOP_TOGGLES) {
    container.appendChild(toggleRow({
      cls: 'circle-override__toggle',
      key,
      checked: !!override?.[key],
      label: tr(`circle.override.${key}`),
      onToggle: (checked) => emit({ [key]: checked }),
    }));
  }

  // the member's capability opt-outs (only the opt-outable caps of enabled apps).
  renderCapabilityOptOuts(container, { sources, policy, override, tr, emit });

  const save = document.createElement('button');
  save.type = 'button';
  save.className = 'cc-btn cc-btn--quiet circle-override__save';
  save.textContent = tr('circle.settings.save');
  save.addEventListener('click', () => { if (typeof onSave === 'function') onSave(); });
  container.appendChild(save);

  return container;
}

/**
 * the member's capability opt-outs. Lists the OPT-OUTABLE capabilities (admin freedom
 * 'optional' or a privacy floor) of the enabled apps; a checked box = "I participate", unchecking =
 * opt out. Emits the FULL updated `capabilityOptOuts` list (mergeMemberOverride replaces it wholesale).
 */
function renderCapabilityOptOuts(container, { sources, policy, override, tr, emit }) {
  if (!Array.isArray(sources) || !sources.length) return;
  const matrix = buildCapabilityMatrix(sources, {
    enabledApps: Array.isArray(policy?.apps) && policy.apps.length ? policy.apps : null,
    template:    policy?.capabilities || {},
    optOuts:     override?.capabilityOptOuts || [],
  });
  const optOutable = matrix.filter((r) => r.enabled && r.optOutable);
  if (!optOutable.length) return;

  const current = new Set(override?.capabilityOptOuts || []);
  const sec = document.createElement('section');
  sec.className = 'circle-override__caps';
  const title = document.createElement('h3');
  title.className = 'circle-override__section-title';
  title.textContent = tr('circle.override.capabilities');
  sec.appendChild(title);

  const byApp = new Map();
  for (const r of optOutable) { if (!byApp.has(r.app)) byApp.set(r.app, []); byApp.get(r.app).push(r); }
  for (const [app, rows] of byApp) {
    const h = document.createElement('h4');
    h.className = 'circle-override__subhead';
    h.textContent = tr(`circle.settings.app.${app}`, { defaultValue: app });
    sec.appendChild(h);
    for (const r of rows) {
      const floorTag = r.privacyFloor ? ` (${tr('circle.settings.privacyFloor')})` : '';
      const row = toggleRow({
        cls: 'circle-override__cap-toggle',
        key: r.key,
        checked: !r.optedOut,   // checked = participate; unchecking opts out
        label: `${capabilityLabel(tr, r)}${floorTag}`,
        onToggle: (participate) => {
          const next = new Set(current);
          if (participate) next.delete(r.key); else next.add(r.key);
          emit({ capabilityOptOuts: [...next] });
        },
      });
      row.dataset.cap = r.key;
      sec.appendChild(row);
    }
  }
  container.appendChild(sec);
}

function toggleRow({ cls, key, checked, label, onToggle }) {
  const row = document.createElement('label');
  row.className = cls;
  const box = document.createElement('input');
  box.type = 'checkbox';   // sets: store:member-override — your own override for this circle, saved on Save
  box.checked = checked;
  box.dataset.key = key;
  box.addEventListener('change', () => onToggle(box.checked));
  const span = document.createElement('span');
  span.textContent = label;
  row.append(box, span);
  return row;
}
