import { HISTORY_LOADING } from './restoreHold.js';
import { heldRetireView, removalWaitsToCatchUp, silentMembersLine } from './restoreFinishView.js';

/**
 * Whether a ceremony ENDED (done — close, no retry): `ok`, and `partial` — it did what this device can, and its line
 * says what is left to do elsewhere (retrying here would do the same part again and nothing more).
 * @param {string|null} outcome
 */
export function ceremonyFinished(outcome) { return outcome === 'ok' || outcome === 'partial'; }

/**
 * The line a device ceremony ends on (revoke, replace, claim a companion), as both shells paint it: done, a phrase
 * that is not the owner's, an outcome the ceremony words itself (`circle.<prefix>.outcome_<outcome>` — a clock that
 * is off, a code that ran out), the op's own error, or the ceremony's "failed".
 * @param {{keyPrefix: string, outcome?: string|null, out?: object|null, t: (key: string, o?: object) => string}} a
 * @returns {string}
 */
export function ceremonyOutcomeText({ keyPrefix, outcome = null, out = null, t }) {
  const waits = removalWaitsToCatchUp(out) ? t('circle.revoke.not_finished') : null;
  if (outcome === 'ok') {
    const silent = silentMembersLine(out);
    return [waits ?? t(`circle.${keyPrefix}.done`), ...(silent ? [t(silent.lineKey, silent.lineParams)] : [])].join('\n');
  }
  if (outcome === 'wrong-phrase' || outcome === 'invalid-phrase') return t('circle.enroll.invalid_phrase');
  if (outcome) {
    // partial for a person key alone (no circle was left out) is its own line: what is left is the key
    const what = outcome === 'partial' && out?.undone?.length && out.undone.every((u) => String(u).startsWith('person-key:')) ? 'partial_key' : outcome;
    const key = `circle.${keyPrefix}.outcome_${String(what).replace(/-/g, '_')}`;
    // a retire the restore's hold stopped names the circles it could not finish in (the finish screen's own reading)
    const held = outcome === HISTORY_LOADING ? heldRetireView(out, { t }) : null;
    const said = t(key, held ? { circles: held.circles } : undefined);
    // …and whom to wait for, one line per held circle (the finish screen's own lines)
    if (said && said !== key) return [said, ...(waits ? [waits] : []), ...(held?.silentLines ?? []).map((l) => t(l.lineKey, l.lineParams))].join('\n');
  }
  return out?.error ?? t(`circle.${keyPrefix}.failed`);
}

/**
 * What a ceremony the restore's hold stopped offers besides "try again", as the restore's finish screen offers it (one op
 * behind both doors, so one reading): the circles the person may say they were alone in, and the missing connection
 * point. Both null for any other outcome.
 * @param {{outcome?: string|null, out?: object|null, t?: Function}} a
 * @returns {{alone: object|null, noPoint: object|null}}
 */
export function ceremonyHeldChoices({ outcome = null, out = null, t = null } = {}) {
  if (outcome !== HISTORY_LOADING) return { alone: null, noPoint: null };
  const { alone, noPoint } = heldRetireView(out, { t });
  return { alone, noPoint };
}
