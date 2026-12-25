/**
 * @onderling/item-types — cross-app item-type taxonomy + JSON
 * Schema validation.
 *
 * The default export is a registry pre-loaded with the canonical
 * types. Apps that want a fresh registry call `createRegistry()`
 * and `registerCanonicalTypes(reg)` themselves.
 *
 * Standardisation Phase 52.1 — see
 * `Project Files/Substrates/substrates-v2-coding-plan-2026-05-11.md`.
 */

import { createRegistry }           from './src/registry.js';
export { SYSTEM_PINBOARD_TYPES, NOTICEBOARD_POST_TYPES, NOTICEBOARD_INTENTS, noticeboardIntentOf, isNoticeboardPost, isNoticeboardPostType } from './src/noticeboardPost.js'
// The composable lists' nouns — siblings in the store, but not tasks, so a task listing skips them.
export { LISTS_TYPES } from './src/canonical.js';;
import { registerCanonicalTypes }   from './src/canonical.js';

// The default canonical registry, built on first use (not at import: building it — a new Ajv, its formats, the
// canonical set — was the one large module cost of ours on a phone's path to the first paint). The first call builds
// it fully before answering, so a half-built registry is never observable.
let _defaultRegistryValue = null;
function _defaultRegistry() {
  if (!_defaultRegistryValue) {
    const registry = createRegistry();
    registerCanonicalTypes(registry);
    _defaultRegistryValue = registry;
  }
  return _defaultRegistryValue;
}
/** Test-only: whether the default registry has been built yet. */
export const _defaultRegistryBuilt = () => _defaultRegistryValue !== null;

/** Validate an item against its declared type via the default registry. */
export const validate     = (item) => _defaultRegistry().validate(item);
/** Get the raw schema for a type via the default registry. */
export const schema       = (typeName) => _defaultRegistry().schema(typeName);
/** Get metadata for a type via the default registry. */
export const metadata     = (typeName) => _defaultRegistry().metadata(typeName);
/** List every registered canonical type name. */
export const list         = () => _defaultRegistry().list();
/** Register a new type on the default registry (app-extension path). */
export const registerType = (name, schemaDef, opts) =>
  _defaultRegistry().registerType(name, schemaDef, opts);

// Lower-level surface for callers that want a fresh registry.
export { createRegistry }         from './src/registry.js';
export { registerCanonicalTypes, CHANGED_BY } from './src/canonical.js';
export { registerDeclaredTypes }  from './src/declaredTypes.js';
export { CANONICAL_TYPES }        from './src/canonical.js';
export { CANONICAL_FIELD_CLOCKS, CANONICAL_SET_UNIONS, CANONICAL_CLAIMS, OWN_SCOPE_TYPES } from './src/canonical.js';
export { READ_MARKS_SET_UNION } from './src/types/readMarks.js';
export { MESSAGE_REQUEST_SET_UNION, MESSAGE_REQUEST_STATES } from './src/types/messageRequest.js';
export { OFFERING_ASK_STATES } from './src/types/offeringAsk.js';
export { NAMESPACE }              from './src/baseSchema.js';
export { EMBEDS_SCHEMA }          from './src/embedsSchema.js';

// App-adoption helpers (Phase 52.7) — adapt item-store-style items
// (addedAt/addedBy/text) to the canonical schema shape before validation.
import { adaptForCanonical }            from './src/adapter.js';
export { adaptForCanonical, makeValidateCanonical } from './src/adapter.js';

/** Adapt + validate via the default registry. Returns `{ok, errors?}`. */
export const validateCanonical = (item) => _defaultRegistry().validate(adaptForCanonical(item));
export { INBOX_ITEM_SCHEMA, INBOX_KIND, isInboxItem } from './src/types/inbox-item.js';
// The reminder rules (a closed vocabulary) and the time anchors they apply to.
export { REMINDER_RULE_KINDS, parseReminderRule, isReminderRule, TIME_ANCHORS, timeAnchorOf, ITEM_REMINDERS_SCHEMA } from './src/reminderRules.js';
// The contact type's doors and its keyless row: the closed set of channels, and the shape every reader of the
// contact book is tested over.
export {
  CHANNELS, isChannel, channelOfWebid, isKeylessContact, KEYLESS_REFUSAL, KEYLESS_CONTACT_EXAMPLE,
} from './src/types/contact.js';
