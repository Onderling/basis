/**
 * paramsService — the composition seam for the parameter register (#36), basis side.
 *
 * The register is substrate (`@onderling/item-store` `createParamRegistry` / `setParam`); this is the
 * composition root that populates it by DI (invariant 5: the app declares its SETTABLE params INTO the
 * substrate register; the substrate never up-imports the app) and wires the `set-param` op to the value-
 * routing homes.
 *
 * VALUE ROUTING (#36 decision C) — REUSE the existing homes, no new sync plumbing:
 *   • device + agent → `@onderling/local-store` `createSettingsModule` — the `shared.json` + `devices/<id>.json`
 *     split (cross-app-settings convention), already extracted rule-of-two (Pinboard → Tasks V1). A param KEY is
 *     a settings field; scope maps `device → 'device'`, `agent → 'shared'`.
 *   • circle → the circle policy's EXISTING `settings` map (per-circle setting values keyed by field), reached
 *     through the injected circle-policy store. No new `params` slot — a circle-scoped param IS a circle
 *     setting value, so it reuses the home already there (no duplication).
 *
 * ONE SOURCE OF TRUTH (decision a): the settings module's SCHEMA is DERIVED from the register's `userParams()`
 * — device-scoped user keys become `deviceFields`, agent-scoped become `sharedFields`, defaults come from the
 * register. The register declares once; the store persists; nothing maintains a second field list.
 *
 * Only kind:user params are declared into the register (a kind:internal param is immutable by construction —
 * decision E — so it has no settable value and is never here). `set-param` refuses everything else.
 */
import { storageName } from './storageRegister.js';   // every storage name from the one register
import { ASSISTANT_MEMORY_DEFAULT_KEY, DEFAULT_MEMORY_MODE, MEMORY_MODES } from './botThreads.js';
import { createParamRegistry, setParam, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';
import { createSettingsModule } from '@onderling/local-store';
// The default VALUE is imported from the declaration site, so there is one source of truth for the number;
// a fitness test pins that the register's declared default equals the exported const (agreement, not a copy).
import { ASK_DEFAULT_TTL_MS } from './nearbyAsks.js';
import { DEFAULT_RETENTION_DAYS } from './retentionPref.js';
import { DEFAULT_SHARE_NKN_ADDRESS, SHARE_NKN_ADDRESS_PARAM_KEY } from './addressSharing.js';
import { SYNC_SILO_PARAM_KEYS, SYNC_KRINGEN_OFF_PARAM_KEY, SYNC_FILE_BYTES_PARAM_KEY, DEFAULT_SILO_HOLD, DEFAULT_FILE_BYTES, FILE_BYTES_MODES } from './syncSelection.js';
import { DEFAULT_SURFACE_PREF, SURFACE_PREF_PARAM_KEY, SURFACE_PREFS } from './surfacePref.js';
import { TRANSPORT_MODES } from './circleSettingsControls.js';
import { DEFAULT_THEME_PREF, THEME_PREFS } from './themePref.js';
import {
  LOOK_IDS, DEFAULT_LOOK, LOOK_PARAM_KEY, LOOK_EVENING_PARAM_KEY, DEFAULT_LOOK_EVENING,
  EVENING_FROM_PARAM_KEY, EVENING_UNTIL_PARAM_KEY, EVENING_FROM, EVENING_UNTIL,
} from './looks.js';
import { ASSISTANT_APPS } from './assistantApps.js';
import { START_SCREEN, START_SCREEN_CHOICES } from './startScreen.js';
import { PLUS_MIDDLE, PLUS_MIDDLE_KEY, PLUS_MIDDLE_CHOICES } from './plusDial.js';
import { NOTIFY_WINDOW_KEY, NOTIFY_WINDOW_DAYS } from './readMarks.js';
import { KEEP_DAYS_KEY, KEEP_DAYS } from './nearbyKept.js';
import { OWN_RECORD_KEY, OWN_RECORD, OWN_KEEP_WEEKS_KEY, OWN_KEEP_WEEKS } from '../ownActions.js';
import { ACT_SEARCH_TOP_K_KEY, ACT_SEARCH_TOP_K } from '../assistant/actSearchTopK.js';
import { NOTIFY_POLICY_PARAMS } from './notifyBanner.js';
import { ASSIGN_POLICY, ASSIGN_POLICY_KEY, NAMES_KEY, NAMES_POLICY, PASSED_KEY, PASSED_POLICY, PASSED_DAYS_KEY, PASSED_KEEP_DAYS, CANCEL_KEY, CANCEL_POLICY, REMINDERS_KEY, REMINDERS_DEFAULT, QUIET_KEY, QUIET_DEFAULT, USAGE_VISIBLE_KEY, USAGE_VISIBLE, MONTHLY_TOKEN_LIMIT_KEY, MONTHLY_TOKEN_LIMIT, ROLES_KEY, ROLES_PRESET, HOUSEHOLD_IN_APP_KEY, IN_APP_MODE, CALENDAR_FEED_KEY, CALENDAR_FEED_MODE, ASSIGN_POLICIES, NAMES_POLICIES, PASSED_POLICIES, CANCEL_POLICIES, REMINDERS_MODES, USAGE_VISIBILITY, ROLES_PRESETS, IN_APP_MODES, CALENDAR_FEED_MODES } from './botSettings.js';
import { REMINDER_RULES_KEY, REMINDER_RULES_PARAM } from './reminderWords.js';
import { JUDGE_DROP_SILENTLY_KEY } from '../core/handlers/driverMatchNotify.js';
import { MATCH_JUDGE_PER_DAY_KEY, MATCH_JUDGE_PER_DAY } from './matchJudgeBudget.js';

/**
 * The settable (kind:user) params basis governs — the worked-example cluster. Grows as more clusters migrate;
 * each entry is `{ key, scope, kind:'user', default }` with the default sourced from the declaration site.
 */
/**
 * The developer switch: the Advanced screen (raw parameter keys and values — a developer tool) is shown only when this is
 * on, in every build (the dev client is a person's daily app, so a build flag decides nothing). Off by default; set
 * through the ordinary set-param path until the register-projected settings surface exists.
 */
export const DEVELOPER_PARAM_KEY = 'app.developer';

/** The app's language: the device's own (empty), or one the person picks. */
const APP_LANG_CHOICES = Object.freeze([
  Object.freeze({ value: '', labelKey: 'circle.params.opt.lang_device' }),
  Object.freeze({ value: 'nl', labelKey: 'circle.params.opt.nl' }),
  Object.freeze({ value: 'en', labelKey: 'circle.params.opt.en' }),
]);

/** Whether the registry's pod copy also carries each circle's member list (My data's switch). */
export const POD_MEMBER_LISTS_PARAM_KEY = 'pod.carriesMemberLists';

export const BASIS_USER_PARAMS = [
  { key: 'nearby.ask.defaultTtlMs', scope: PARAM_SCOPE.AGENT,  kind: PARAM_KIND.USER, default: ASK_DEFAULT_TTL_MS },
  // The windowed-class retention default — INTERNAL since the cleanup redesign (the conversation is the
  // RECORD and never expires by policy; the user's act is the explicit purgeConversation control, an
  // operation, not a param). Kept in the register so the boot readers (`getParamValue('retention.chatDays')`)
  // still resolve; kind matches the declaration site, per the declare-agreement guard.
  { key: 'retention.chatDays',      scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: DEFAULT_RETENTION_DAYS },
  // Registered 2026-08-10 (review finding 2): declared kind:user at their sites but governed by no register
  // (inert settability). Defaults MUST match the declaration site — the duplicate-vocab guard enforces agreement.
  { key: 'calendarEmission.defaultDurationMin', scope: PARAM_SCOPE.AGENT,  kind: PARAM_KIND.USER, default: 30 },
  { key: 'onlineCadence.pollIntervalMs',        scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.USER, default: 5000 },
  // The personal history mirror's switch: ON by default (Frits, 2026-11-30: "one of the promises of attaching a pod").
  // It runs only with a pod session (no pod, nothing to write to), so in effect: on once a pod is attached. A person
  // can turn it off; boot reads it to wire the sealed follower sink.
  { key: 'history.mirror',                      scope: PARAM_SCOPE.AGENT,  kind: PARAM_KIND.USER, default: true },
  // Whether the registry's pod copy carries each circle's MEMBER LIST and this device's own announcement, beside the
  // circle's rules rows it always carries. On by default; My data has the plain switch to turn it off (Frits 2026-12-27)
  { key: POD_MEMBER_LISTS_PARAM_KEY,            scope: PARAM_SCOPE.AGENT,  kind: PARAM_KIND.USER, default: true },
  // The pod-session door's first retry while the pod could not be reached (a start offline with the session held);
  // each next try waits twice as long, up to five minutes, until the mirrors attach. A device's own network, so DEVICE.
  { key: 'pod.sessionRetryMs',                  scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 15_000 },
  // Instant restore's recency window (per circle, whichever half is LARGER wins): everything from the
  // last N days plus the newest M entries hydrate first, so conversations open live; the rest lands in
  // the background. Agent-scoped: the window is a preference of the PERSON, not of one device.
  { key: 'history.restore.recencyDays',         scope: PARAM_SCOPE.AGENT,  kind: PARAM_KIND.USER, default: 30 },
  { key: 'history.restore.maxPerCircle',        scope: PARAM_SCOPE.AGENT,  kind: PARAM_KIND.USER, default: 500 },
  // The wake-nudges switch (offline delivery) — consolidated from the bare cc-wake-nudges
  // AsyncStorage key (the device-params consolidation's exemplar). DEVICE scope: a wake token is
  // per install. The Settings CONTROL is the proper door (it runs the whole permission→token→relay
  // chain); a raw form write converges at the next boot's restore.
  { key: 'wake.nudges',                         scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.USER, default: true },   // on by default: decisions 2026-07-31
  // "Never share my global address" — consolidated from the bare cc.shareNknAddress key. The register
  // read is now the ENFORCED value everywhere (realAgent's contact-QR gate reads it live); before the
  // consolidation the enforcement sites read an opt no shell ever passed — the setting was UI-only.
  { key: SHARE_NKN_ADDRESS_PARAM_KEY,           scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.USER, default: DEFAULT_SHARE_NKN_ADDRESS },
  // What THIS device holds of what its owner's devices sync (sync-policy §11): per silo, per kring, and the
  // file bytes. Device scope — a device's own choice about itself, never a claim about another device.
  { key: SYNC_SILO_PARAM_KEYS.chat,             scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.USER, default: DEFAULT_SILO_HOLD },
  { key: SYNC_SILO_PARAM_KEYS.tasks,            scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.USER, default: DEFAULT_SILO_HOLD },
  { key: SYNC_SILO_PARAM_KEYS.contacts,         scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.USER, default: DEFAULT_SILO_HOLD },
  { key: SYNC_KRINGEN_OFF_PARAM_KEY,            scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.USER, default: '' },
  { key: SYNC_FILE_BYTES_PARAM_KEY,             scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.USER, default: DEFAULT_FILE_BYTES, choices: FILE_BYTES_MODES },
  // The bot-reply surface preference (inline / screen / chat) — consolidated from the bare
  // cc.surfacePref key; both shells' stores ride registerSurfacePrefIo.
  { key: SURFACE_PREF_PARAM_KEY,                scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.USER, default: DEFAULT_SURFACE_PREF, choices: SURFACE_PREFS },
  // The device transport mode — consolidated from THREE write-only homes (web localStorage,
  // mobile AsyncStorage, the classic builtin's vault key), none of which was ever read back at
  // boot: the chosen mode silently reset to the default on every restart. realAgent now applies
  // the register value at boot AND on a live set-param.
  { key: 'transport.mode',                      scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.USER, default: TRANSPORT_MODES[0], choices: TRANSPORT_MODES },
  // The three BOOT-ENTANGLED prefs (the consolidation's last keys). Each keeps its bare key as a
  // PRE-BOOT CACHE (the pre-paint theme hook, i18n init, and the transport connect all run before
  // the agent exists); the register is the AUTHORITY: every set writes through here, and the
  // shells reconcile cache←register once the agent is up (register wins; the live apply follows).
  { key: 'display.theme',                       scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.USER, default: DEFAULT_THEME_PREF, choices: THEME_PREFS },
  // The look (Cool · Neutral · Warm, looks.js) and "Warmer in the evening" follow the PERSON to their devices (shared);
  // light or dark above stays per device, and so do the evening's hours (the device's own clock).
  { key: LOOK_PARAM_KEY,                        scope: PARAM_SCOPE.AGENT,  kind: PARAM_KIND.USER, default: DEFAULT_LOOK, choices: LOOK_IDS },
  { key: LOOK_EVENING_PARAM_KEY,                scope: PARAM_SCOPE.AGENT,  kind: PARAM_KIND.USER, default: DEFAULT_LOOK_EVENING },
  { key: EVENING_FROM_PARAM_KEY,                scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.USER, default: EVENING_FROM },
  { key: EVENING_UNTIL_PARAM_KEY,               scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.USER, default: EVENING_UNTIL },
  { key: 'app.lang',                            scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.USER, default: '', choices: APP_LANG_CHOICES },
  { key: 'relay.url',                           scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.USER, default: '' },
  { key: DEVELOPER_PARAM_KEY,                   scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.USER, default: false },
  // Which apps a door's assistant may act in when the door is not a circle (the box's Telegram chat). Set by the
  // owner, read at the door's boot; the model never sets it.
  { key: 'assistant.apps',                      scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.USER, default: ASSISTANT_APPS },
  // where the app opens on this device: Vandaag (default) · the circles list · the tab last used (startScreen.js)
  { key: 'home.startScreen',                    scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.USER, default: START_SCREEN, choices: START_SCREEN_CHOICES },
  // which round button sits on the "+"'s own spot on this device (chat · scan · share · none) — plusDial.js
  { key: PLUS_MIDDLE_KEY,                       scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.USER, default: PLUS_MIDDLE, choices: PLUS_MIDDLE_CHOICES },
  // how long a row of news lives (days); read marks are kept for twice this (the person's own keeping-time)
  { key: NOTIFY_WINDOW_KEY,                     scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.USER, default: NOTIFY_WINDOW_DAYS },
  // how long a Nearby room conversation stays on this device (days; 0 = nothing is kept): Frits 2026-11-09, a setting
  { key: KEEP_DAYS_KEY,                         scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.USER, default: KEEP_DAYS },
  // the person's own acts on this device: whether they are written (on), and for how many weeks (13; 0 keeps everything)
  { key: OWN_RECORD_KEY,                        scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.USER, default: OWN_RECORD },
  { key: OWN_KEEP_WEEKS_KEY,                    scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.USER, default: OWN_KEEP_WEEKS },
  // how many acts the assistant's model is offered for a line, best first (the act search's top k; 3 to 20)
  { key: ACT_SEARCH_TOP_K_KEY,                  scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.USER, default: ACT_SEARCH_TOP_K },
  // a model's match answer with no usable reason is dropped; off = the person is told, on = dropped without a word
  { key: JUDGE_DROP_SILENTLY_KEY,               scope: PARAM_SCOPE.AGENT,  kind: PARAM_KIND.USER, default: false },
  // how many posts the person's own model judges a day for matching, each persona its own count on each device
  // (matchJudgeBudget.js); past it the matching goes on with shared labels only. 0 = the model judges none.
  { key: MATCH_JUDGE_PER_DAY_KEY,               scope: PARAM_SCOPE.AGENT,  kind: PARAM_KIND.USER, default: MATCH_JUDGE_PER_DAY },
  // which kinds of news show a banner while the app is open (banner · list · off), one setting per kind
  ...NOTIFY_POLICY_PARAMS,
  // How much a door's assistant remembers of a person's conversation when they have not chosen (off · short · long);
  // the person's own choice on their thread wins. Set by the bot's admin.
  { key: ASSISTANT_MEMORY_DEFAULT_KEY,          scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.USER, default: DEFAULT_MEMORY_MODE, choices: MEMORY_MODES },
  // Whether a household bot's roles decide who may give a chore to someone else (roles · anyone · self). Set by the
  // bot's admin; enforced at the waist, never by the model.
  { key: ASSIGN_POLICY_KEY,                     scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.USER, default: ASSIGN_POLICY, choices: ASSIGN_POLICIES },
  // Who may see the others' names on a household bot (members · assigners · admin · none): the household's ceiling.
  { key: NAMES_KEY,                             scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.USER, default: NAMES_POLICY, choices: NAMES_POLICIES },
  // What happens to what is done or has passed on a household bot (keep · hide · delete), and how long `hide` shows it.
  { key: PASSED_KEY,                            scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.USER, default: PASSED_POLICY, choices: PASSED_POLICIES },
  { key: PASSED_DAYS_KEY,                       scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.USER, default: PASSED_KEEP_DAYS },
  // Who may cancel an appointment on a household bot (own · admin).
  { key: CANCEL_KEY,                            scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.USER, default: CANCEL_POLICY, choices: CANCEL_POLICIES },
  // Reminders on a household bot (on · off) and the hours nothing is sent ("21:00-08:00").
  { key: REMINDERS_KEY,                         scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.USER, default: REMINDERS_DEFAULT, choices: REMINDERS_MODES },
  { key: QUIET_KEY,                             scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.USER, default: QUIET_DEFAULT },
  // The household's reminder rules (`morning,evening-before,before:5` — today's rhythm); its `before:` is the lead.
  { key: REMINDER_RULES_KEY,                    scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.USER, default: REMINDER_RULES_PARAM },
  // Who sees the household's model use (admin · members), and the monthly limit it is shown against.
  { key: USAGE_VISIBLE_KEY,                     scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.USER, default: USAGE_VISIBLE, choices: USAGE_VISIBILITY },
  { key: MONTHLY_TOKEN_LIMIT_KEY,               scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.USER, default: MONTHLY_TOKEN_LIMIT },
  // What each role may do on the bot: standard | flat (the admin's).
  { key: ROLES_KEY,                             scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.USER, default: ROLES_PRESET, choices: ROLES_PRESETS },
  { key: HOUSEHOLD_IN_APP_KEY,                  scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.USER, default: IN_APP_MODE, choices: IN_APP_MODES },
  { key: CALENDAR_FEED_KEY,                     scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.USER, default: CALENDAR_FEED_MODE, choices: CALENDAR_FEED_MODES },
];

/**
 * The three pre-boot caches, as DATA — which raw storage key mirrors which param.
 *
 * The comment above says this in prose; a guard cannot read prose, and the two names differ on
 * purpose (`basis.theme` predates the register and is a shared web↔mobile contract of its own), so
 * no string comparison finds the pairing. Declared here, beside the params, because this is the one
 * place that knows what the register owns: `lint-register-bypass` reads this map to decide whether a
 * raw `getItem('…')` is a legitimate mirror (marked at its site) or a bypass.
 *
 * A new param does NOT belong here. This list only ever shrinks — an entry leaves when its value can
 * be read from the register at every site that needs it, which is when the pre-boot ordering that
 * forced the cache no longer applies.
 */
export const PARAM_PREBOOT_MIRRORS = Object.freeze({
  [storageName('theme')]:     'display.theme',   // the pre-paint hook in index.html stamps data-theme before any module loads
  [storageName('language')]: 'app.lang',        // i18n initialises before the agent exists
  [storageName('relayUrl')]:     'relay.url',       // the transport connects before the agent exists
});

/**
 * Build a param register seeded with basis's settable params. Injected DOWN into whatever needs the live
 * value or the set op. `extraParams` lets a test or a later cluster declare more without editing this factory.
 */
export function basisParamRegistry(extraParams = []) {
  const reg = createParamRegistry();
  for (const spec of [...BASIS_USER_PARAMS, ...extraParams]) reg.declare(spec);
  return reg;
}

/**
 * The `@onderling/local-store` settings module whose SCHEMA is the register's device/agent user params
 * (decision a — one source of truth). Circle-scoped params are NOT here (they route to the circle policy).
 */
export function settingsModuleForRegister(register, { appId = 'basis' } = {}) {
  const users = register.userParams();
  const deviceFields = users.filter((p) => p.scope === PARAM_SCOPE.DEVICE).map((p) => p.key);
  const sharedFields = users.filter((p) => p.scope === PARAM_SCOPE.AGENT).map((p) => p.key);
  const defaults = Object.fromEntries(
    users.filter((p) => p.scope !== PARAM_SCOPE.CIRCLE).map((p) => [p.key, p.default]),
  );
  return createSettingsModule({ appId, sharedFields, deviceFields, defaults });
}

/**
 * createParamsService — the `set-param` op over the register, callable through the standard skill shape
 * (`callSkill('set-param', { key, value }, ctx)`). One generic op, register-gated: it enforces `kind` (user
 * only) and routes by scope to the real homes. `get-param` reads the live value; `list-user-params` is the
 * settings-form projection seed.
 *
 * @param {object} [opts]
 * @param {object}   [opts.register]     a param register (defaults to `basisParamRegistry()`)
 * @param {object}   [opts.dataSource]   a core.DataSource for the settings module (device/agent scopes)
 * @param {string}   [opts.deviceId]     this install's device id (per cross-app-settings)
 * @param {object}   [opts.circlePolicy] a circle-policy store (`.update(circleId, patch)`) for circle scope
 * @param {object}   [opts.settings]     an explicit settings module (else derived from the register)
 * @param {object}   [opts.homes]        explicit scope→writer override (tests / custom); else built from the stores
 */
export function createParamsService({ register = basisParamRegistry(), dataSource, deviceId, circlePolicy, settings, homes } = {}) {
  const settingsModule = settings ?? (dataSource ? settingsModuleForRegister(register) : null);

  // The default homes: route each scope to its real store. Built ONLY for the scopes the register actually
  // declares a settable param for — a home writer exists iff a param that could reach it exists (so no
  // standing device/circle writer sits as code reached only by tests; it materialises when a real param of
  // that scope migrates). A writer is still a no-op if its store was not injected, so the seam degrades safely
  // (the set updates the in-memory register; only persistence is skipped).
  function defaultHomes(ctx) {
    const circleId = ctx?.circleId;
    const scopes = new Set(register.userParams().map((p) => p.scope));
    const h = {};
    if (scopes.has(PARAM_SCOPE.DEVICE)) {
      h.device = async ({ key, value }) => {
        if (settingsModule && dataSource) await settingsModule.updateSettings({ dataSource, deviceId, patch: { [key]: value }, scope: 'device' });
      };
    }
    if (scopes.has(PARAM_SCOPE.AGENT)) {
      h.agent = async ({ key, value }) => {
        if (settingsModule && dataSource) await settingsModule.updateSettings({ dataSource, deviceId, patch: { [key]: value }, scope: 'shared' });
      };
    }
    if (scopes.has(PARAM_SCOPE.CIRCLE)) {
      h.circle = async ({ key, value }) => {
        if (circlePolicy && circleId) await circlePolicy.update(circleId, { settings: { [key]: value } });
      };
    }
    return h;
  }

  const service = {
    register,
    settingsModule,
    /**
     * hydrate — the READ side (#36): load persisted kind:user param VALUES from the homes into the
     * register, so `valueOf` (and `get-param`) return the synced value, not just the code default. Call at
     * boot (device/agent scope) and per-circle-open (circle scope). Only genuinely-set values (≠ the code
     * default) become overrides — an unset param stays at its default. kind:internal params are never here.
     */
    async hydrate({ circleId } = {}) {
      const users = register.userParams();
      if (settingsModule && dataSource) {
        const loaded = await settingsModule.loadSettings({ dataSource, deviceId });
        for (const p of users) {
          if (p.scope !== PARAM_SCOPE.CIRCLE && loaded[p.key] !== undefined && loaded[p.key] !== p.default) {
            register.setValue(p.key, loaded[p.key]);
          }
        }
      }
      if (circlePolicy && circleId) {
        const policy = await circlePolicy.get(circleId);
        const cs = (policy && policy.settings) || {};
        for (const p of users) {
          if (p.scope === PARAM_SCOPE.CIRCLE && cs[p.key] !== undefined && cs[p.key] !== p.default) {
            register.setValue(p.key, cs[p.key]);
          }
        }
      }
      return register;
    },
    async callSkill(op, args = {}, ctx = {}) {
      switch (op) {
        case 'set-param': return setParam(register, args, { homes: homes ?? defaultHomes(ctx) });
        case 'get-param': return register.has(args.key)
          ? { ok: true, key: args.key, value: register.valueOf(args.key) }
          : { ok: false, error: 'param-unknown', key: args.key };
        case 'list-user-params': return { ok: true, params: register.userParams() };
        default: throw new Error(`paramsService.callSkill: unknown op "${op}"`);
      }
    },
  };
  return service;
}
