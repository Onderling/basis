/**
 * NKN FOR ONE CONTACT, as the contact's thread shows it (decision 2026-12-03, "NKN per persona, switched on by the
 * person"): the period NKN is on for them (off · an hour · a day · a week · always), a period that ran out said as ended,
 * and the question asked on opening a contact whose card names NKN only while NKN is off for them: "Turn on NKN for
 * this person?" with an hour, a day or a week (always is a decision for the connection points, not a tap in a thread).
 *
 * One answer for both shells, read from the agent's one view (`household.getNknChoices`) and the contact's book row;
 * a flip goes through `household.setNknChoice`. Nothing here stores anything.
 */
import { contactParts } from './contactId.js';
import { NKN_PERIODS } from './nknSwitch.js';

/** What the thread offers, in order: off, then the periods. */
export const CONTACT_NKN_CHOICES = Object.freeze(['off', ...NKN_PERIODS]);
/** What the question on opening offers: the periods a tap may pick (always lives under the connection points). */
export const CONTACT_NKN_ASK = Object.freeze(['hour', 'day', 'week']);

/** A contact the card says can be reached over NKN only: an NKN address, and no connection point. */
export function isNknOnlyContact(row) {
  if (!row || typeof row !== 'object') return false;
  const hasNkn = typeof row.nknAddr === 'string' && row.nknAddr !== '';
  const points = Array.isArray(row.points) ? row.points.filter(Boolean) : [];
  return hasNkn && points.length === 0;
}

/**
 * The thread's NKN state for a contact.
 * @param {{ row: object|null, contactId: string, view: object|null }} a  `view`: `getNknChoices`'s answer
 * @returns {null | { choice: string, on: boolean, ended: boolean, until: number|null, nknOnly: boolean, ask: boolean }}
 *   null when NKN cannot be switched here (the box, a view not known, a contact with no NKN address)
 */
export function contactNknState({ row = null, contactId, view = null } = {}) {
  if (!view || view.known !== true || view.runsNkn === false) return null;
  if (!row || typeof row.nknAddr !== 'string' || !row.nknAddr) return null;   // their card names no NKN address: nothing to switch
  const c = view.contacts?.[contactParts(contactId).webid] ?? null;
  const on = c?.on === true;
  const ended = c?.ended === true;
  const choice = on ? c.period : 'off';
  const nknOnly = isNknOnlyContact(row);
  return { choice, on, ended, until: on ? (c.until ?? null) : null, nknOnly, ask: nknOnly && !on };
}

/**
 * THE CONNECTION POINTS SCREEN'S NKN SECTION: this profile always on, and "my own devices" (off · a period · always),
 * from the same view; null when NKN cannot be switched here (the box, a view not known).
 * @returns {null | { personaAlways: boolean, ownDevices: string, ownDevicesEnded: boolean, nobodyCanReach: boolean }}
 */
export function nknSettingsState(view) {
  if (!view || view.known !== true || view.runsNkn === false) return null;
  const own = view.ownDevices ?? null;
  return {
    personaAlways: view.persona?.on === true,
    ownDevices: own?.on ? own.period : 'off',
    ownDevicesEnded: own?.ended === true,
    nobodyCanReach: view.nobodyCanReach === true,
  };
}

/** A switch on the connection points screen: the op's args (`persona` always/off, `ownDevices` a choice). */
export function nknSettingsArgs({ scope, choice, persona = null }) {
  if (scope === 'persona' && (choice === 'always' || choice === 'off')) return { scope, period: choice, ...(persona && persona !== 'default' ? { persona } : {}) };
  if (scope === 'ownDevices' && CONTACT_NKN_CHOICES.includes(choice)) return { scope, period: choice, ...(persona && persona !== 'default' ? { persona } : {}) };
  return null;
}

/** A choice picked in the thread or the question: the op's args. */
export function contactNknArgs({ contactId, choice, persona = null }) {
  if (!CONTACT_NKN_CHOICES.includes(choice)) return null;
  return { scope: 'contact', contactId: contactParts(contactId).webid, period: choice, ...(persona && persona !== 'default' ? { persona } : {}) };
}
