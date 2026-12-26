/**
 * manifestSources — the ONE list of manifests the app runs.
 *
 * Three sets, all declared here and nowhere else:
 *
 *   • the CATALOGUE — the app manifests both shells merge into their dispatch catalogue and key by origin
 *     (`manifestsByOrigin`). ORDER MATTERS: an op id two apps both declare resolves to the earlier one, so
 *     tasks comes before household (a circle's items are tasks — `addTask` must not land as a household
 *     chore, which is how "@assistant add X" once went to the wrong place), and agents comes last (any future
 *     collision resolves to the established app). The web and mobile shells each held their own copy of
 *     this list with a comment asking them to stay in the same order; they read this one now.
 *   • the DOOR manifests — the ops a door that is not a circle offers about the person's own thread with it.
 *   • the PLUMBING — cross-cutting manifests that are composed elsewhere than the catalogue: the parameter
 *     register's ops (routed on the waist's `params` branch, offered to connections) and the device-log
 *     lanes, whose declared `appends` are what each lane's rail derives its allowed kinds from.
 *
 * Readers: both shells' catalogue composition, the surface-coverage snapshot, and the guard
 * `lint-manifest-scopes` — so "a manifest the app runs" and "a manifest the guard checks" are the same set
 * by construction, not by a glob that misses the ones declared outside `apps/<app>/manifest.js`.
 */
import { basisManifest } from '../../manifest.js';
import { mockTasksManifest, mockPinboardManifest, mockFolioManifest } from '../core/manifests/mockManifests.js';
import { householdManifest } from '../../../household/manifest.js';
import { calendarManifest } from '../../../calendar/manifest.js';
import { listsManifest } from '../../../lists/manifest.js';
import { agentsManifest } from '../../../agents/manifest.js';
import { paramsManifest } from './paramsManifest.js';
import { governanceManifest } from './governanceManifest.js';
import { membershipManifest } from './membershipManifest.js';
import { keyManifest } from './keyManifest.js';
import { grantsManifest } from './grantsManifest.js';
import { itemsManifest } from './itemsManifest.js';
import { chatManifest } from './chatManifest.js';
import { messagesManifest } from './messagesManifest.js';
import { assistantManifest } from './assistantManifest.js';
import { toolsManifest } from './toolsManifest.js';   // a circle's toolboxes (L1035): the box's door, beside the assistant
import { isGenericOpId, decodeGenericOpId } from '@onderling/app-manifest';

/**
 * The catalogue manifests, in dispatch order.
 * @param {object} [a]
 * @param {object} [a.householdManifest] — the household manifest instance the shell's agent carries (web hands
 *   `agent.manifest`, mobile may inject one at boot); defaults to the real one
 * @returns {object[]}
 */
export function catalogueManifests({ householdManifest: injected } = {}) {
  return [
    basisManifest,
    mockTasksManifest,
    injected ?? householdManifest,
    mockPinboardManifest,
    mockFolioManifest,
    calendarManifest,
    listsManifest,
    agentsManifest,
  ];
}

/** The plumbing manifests: the parameter register, the one op that passes a line on, then the device-log lanes. */
export const PLUMBING_MANIFESTS = Object.freeze([
  paramsManifest,
  messagesManifest,
  governanceManifest,
  membershipManifest,
  keyManifest,
  grantsManifest,
  itemsManifest,
  chatManifest,
]);

/** The manifests a door that is not a circle adds to its catalogue (the box's Telegram chat): its own ops. */
export const DOOR_MANIFESTS = Object.freeze([assistantManifest, toolsManifest]);

/** Every manifest the app runs — the set the manifest guards read. */
export function allManifests() {
  return [...catalogueManifests(), ...PLUMBING_MANIFESTS, ...DOOR_MANIFESTS];
}

/**
 * Does a manifest the app runs declare this op? `qualified` names the app (`pinboard.listOpen`); a bare id counts only
 * when exactly ONE app declares it (as the bot's door map reads it — two declarers is ambiguous, refused); a generic op
 * (`__generic__:app:atom:noun`) counts when its app declares the noun. A door reaches declared ops only — its role
 * widens which of them a person reaches, never the set itself.
 * It reads the DEFAULT household manifest (`allManifests()`), not one a shell may inject: should a shell ever inject
 * a wider one, a door there refuses more, never less — it fails closed.
 * @param {string} qualified
 * @returns {boolean}
 */
export function opDeclared(qualified) {
  const s = String(qualified ?? '');
  const manifests = allManifests();
  const dot = s.indexOf('.');
  const app = dot > 0 ? s.slice(0, dot) : null;
  const known = app && manifests.some((m) => m.app === app);
  if (!known) return manifests.filter((m) => declares(m, m.app, s)).length === 1;
  return manifests.some((m) => m.app === app && declares(m, app, s.slice(dot + 1)));
}

function declares(m, app, opId) {
  if ((m.operations ?? []).some((o) => o?.id === opId)) return true;
  const generic = isGenericOpId(opId) ? decodeGenericOpId(opId) : null;
  return Boolean(generic && generic.app === app && (m.nouns?.[generic.noun] || (m.itemTypes ?? []).includes(generic.noun)));
}
