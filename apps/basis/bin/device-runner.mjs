#!/usr/bin/env node
/**
 * A DEVICE OF YOURS THAT NEVER SLEEPS — basis, headless, on a machine you keep running.
 *
 * Not a bot and not a server: the same agent the web and mobile shells boot, composed here with no
 * screen. It holds an identity in a file vault, joins the relay, is a full member of your circles, and
 * takes delivery of what arrives while your phone is in a drawer — then hands each turn to your other
 * devices, so the thread reads the same everywhere.
 *
 * That is the whole idea, and it is why this file is short. The lane table is the SAME one both shells
 * build (`src/v2/circleLanes.js`); the contact thread is the same channel; the router is the same
 * router. What a shell supplies as "repaint this" it supplies as "store this", and nothing else differs.
 * If that stops being true, this file has grown something it should not have.
 *
 * Telegram is optional and secondary. With a token present the same process also answers on Telegram,
 * which is why the personal box runs ONE process rather than two; without one it is simply a device.
 *
 *   ONDERLING_RELAY_URL=wss://<relay-domain> node bin/device-runner.mjs --data-dir ~/.basis-device
 *
 * Env:
 *   ONDERLING_RELAY_URL      the relay to dial. Absent → local-only (no wire; useful for a first boot)
 *   ONDERLING_RELAY_CODE     that relay's tester code, when its operator set one: kept in the vault for that relay
 *                            (`set-relay-code`), never logged. Absent → the code kept earlier, if any
 *   BASIS_VAULT_PASSPHRASE   the vault key, REQUIRED (on a box: BOX_VAULT_PASSPHRASE in its .env); never a file in the data dir
 *   TG_BOT_TOKEN             optional — also answer on Telegram (from the environment only; empty = no Telegram)
 *   TG_ALLOWED_CHAT_IDS      Telegram ids let in without a code (a bootstrap); everyone else needs an admin's code
 *   ONDERLING_PROFILE_KIND   `function` on a household bot's own node: its profile is the bot's, its inbox a door
 *   TG_ADMIN_UID             optional — the Telegram user id of the bot's admin; unset → the first person admitted
 *   ONDERLING_TELEGRAM_API_ROOT optional — a Bot API server of one's own (Telegram's self-hosted one); default Telegram's
 *   ONDERLING_WALK_LOG_TURNS off|redacted|full — conversation turns in the walk log (default off; the flag wins)
 *   PRIVATEMODE_API_KEY      optional — the confidential LLM route for free text
 *   BASIS_APP_URL            the web app: a household bot's screen and identity links go into it (the role defaults it to
 *                            the public app); without it a screen cannot be connected and an offer prints without a link
 *   ONDERLING_FEEDBACK_CONTACT_CARD optional — the build's feedback contact card (`onderling-contact://…`, the one the apps
 *                            seed); a person who gives the bot feedback about the app gets its link to add (BASIS_APP_URL)
 *   ONDERLING_PRIMARY_DEVICE  optional — `1`: this device is the person's PRIMARY contact address (sync-policy
 *                            §12): it registers the profile and person addresses as primary on every relay, and
 *                            its per-circle addresses take the primary slot on the roster, so a direct message
 *                            lands HERE and not on the phone. The headless form of the tap on Mij / My data;
 *                            enrolling alone never makes a box primary. Asked at install (deploy/box/install.sh);
 *                            claimed at start only while no other device holds it (claimAtStart), so a person who
 *                            moved it to another device in the app keeps that choice; carried to the siblings.
 *
 * Flags: --data-dir · --lang · --walk-log · --walk-log-turns off|redacted|full (default off) · --show-offer (print an add-a-device offer and exit) ·
 *        --enrol (phone-first: paste the phone's offer, type the phrase, exit; then start as usual) ·
 *        --persona <name|id> (with --enrol, repeatable: the person's personas this box holds) · --no-general
 *        Prefer the pick --enrol offers on a terminal over --persona: a persona's name typed on the command line stays in
 *        the shell's history and shows in the host's process list, and a name can say more than the person meant to.
 *
 * The recovery phrase is NEVER read from the environment or a file here. A device is enrolled by a
 * ceremony that asks for it, once (`--enrol`, on stdin, echo off on a terminal); storing it beside the
 * machine that runs unattended would hand the whole account to anyone who reads that machine's disk.
 */
import { contactParts, contactRowNamed } from '../src/v2/contactId.js';
import { storageName } from '../src/v2/storageRegister.js';   // every storage name from the one register
import { AsyncLocalStorage } from 'node:async_hooks';
import { readFileSync, writeFileSync, existsSync, mkdirSync, appendFileSync, rmSync, statSync, readdirSync, renameSync } from 'node:fs';
import nodeCrypto, { randomBytes } from 'node:crypto';
import { homedir, hostname } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { VaultNodeFs } from '@onderling/vault';
import { flushPendingSaves, onNotReadableChange } from '@onderling/local-store';
import { storeNoticeView } from '../src/v2/storeNotice.js';

import { createRealHouseholdAgent } from '../src/web/realAgent.js';
import { bootFailureNotice } from '../src/v2/bootFailure.js';
import { initLocalisation, t } from '../src/localisation.js';
import { createTelegramRunner } from '../src/telegram/runner.js';
import { loadAssistantItems } from '../src/v2/assistantEngine.js';
import { interpretToCommand } from '../src/v2/interpretCommand.js';
import { createBotUsers, contactBookStore, createDoorAdmit } from '../src/v2/botUsers.js';
import { createBotThreads, dataSourceRowStore, ASSISTANT_MEMORY_DEFAULT_KEY } from '../src/v2/botThreads.js';
import { boxHistoryComposition } from '../src/v2/boxHistory.js';
import { withAssistantOps } from '../src/v2/assistantOps.js';
import { createBotAdmission } from '../src/v2/botAdmission.js';
import { createInboxDoor } from '../src/v2/inboxDoor.js';
import { createInboundAdmission } from '../src/v2/inboundAdmission.js';
import { makeAdmittedCoMember } from '../src/v2/admittedCoMember.js';
import { makeCarriedTurnLanding } from '../src/v2/contactTurnFan.js';
import { createPersonReach } from '../src/v2/doorReach.js';
import { createBotScreens, encodeScreenLaunchLink, SCREEN_CALL_BUDGET, endPreTicketToolboxGrants } from '../src/v2/botScreens.js';
import { createIdentityLink, createLinkTombstones, linkedCompanionSkill } from '../src/v2/botIdentityLink.js';
import { IDENTITY_LINK_REVOKE_SUBTYPE, LINKED_COMPANION_OP } from '../src/v2/identityLink.js';
import { createBotCircles, botCircleHandle } from '../src/v2/botCircles.js';
import { createCircleDoors } from '../src/v2/circleDoor.js';
import { composeCircleRunner } from '../src/telegram/circleRunner.js';
import { joinCircleFromInvite } from '../src/v2/circleInvite.js';
import { leaveCircleLocally, stillInCircle } from '../src/v2/circleMembershipHygiene.js';
import { createModelWatch, MODEL_WATCH_EVERY_MS } from '../src/v2/modelWatch.js';
import { createBoxAlert } from '../src/v2/boxAlert.js';
import { createExportKeyFile } from '../src/v2/exportKeyFile.js';
import { createScreenNudge } from '../src/v2/screenNudge.js';
import { HOUSEHOLD_BOT_STORE_OPTS } from '../src/v2/householdBotStore.js';
import { createHouseholdInApp } from '../src/v2/householdInApp.js';
import { createStepUp, STEP_UP_SUBTYPE } from '../src/v2/stepUp.js';
import { SCREEN_OFFER_SUBTYPE, SCREEN_REFUSED_SUBTYPE, SCREEN_WAITING_SUBTYPE } from '../src/v2/screenView.js';
import { SURFACE_GRANT_TTL_MS } from '../src/v2/surfaceGrants.js';
import { screenColumnFor, exposeDoorToScreens, screenToolboxRefusal } from '../src/v2/screenActing.js';
import { parsePairingOffer } from '../src/v2/connectionPairing.js';
import { createReminderTick } from '../src/v2/botReminderTick.js';
import { createHostTick } from '../src/v2/hostTick.js';
import { createOwnDevicesStore } from '../src/v2/ownDevicesStore.js';
import { createIntentionBook } from '../src/v2/intentionBook.js';
import { createIntentionRunner } from '../src/v2/intentionRunner.js';
import { createChangeFeed } from '../src/v2/changeFeed.js';
import { OWN_DEVICES_SCOPE } from '../src/v2/grantsManifest.js';
import { exportDirFiles } from '../src/v2/exportDirFiles.js';
import { createExportRequestJob } from '../src/v2/exportRequest.js';
import { seedAnnounceRows, isAnnounceRow, runRowThroughDoor } from '../src/v2/announceRows.js';
import { createCircleRowGate } from '../src/v2/circleRowGate.js';
import { rosterBindingVerifier } from '../src/v2/membershipRail.js';
import { moveOverviewSwitchesToRows, switchWeekOverview } from '../src/v2/weekOverviewRows.js';
import { createAnnouncer } from '../src/v2/announcements.js';
import { botHelpLines } from '../src/v2/botHelp.js';
import { createCommandMenus } from '../src/v2/botCommandMenu.js';
import { verifyTelegramLaunch } from '../src/v2/telegramLaunch.js';
import { welcomeLines, basicModeLines } from '../src/v2/botWelcome.js';
import { exportFromHost, importHousehold } from '../src/v2/householdExport.js';
import { createBotFeeds } from '../src/v2/botFeeds.js';
import { loadFeedCompanion } from '../src/v2/feedCompanion.js';
import { createCompanionGrants, COMPANION_GRANT_SUBTYPE } from '../src/v2/companionGrant.js';
import { DataPart, Parts, PeerGraph } from '@onderling/core';
import { createExportShelf, EXPORT_KEY_FILE, UNLOCKED_KEY_FILE, unlockedSecret } from '../src/v2/householdExportShelf.js';
import { REMINDERS_KEY, QUIET_KEY, remindersModeFrom, quietHoursFrom, ROLES_KEY, rolesPresetFrom, HOUSEHOLD_IN_APP_KEY, inAppModeFrom, CALENDAR_FEED_KEY, calendarFeedFrom } from '../src/v2/botSettings.js';
import { REMINDER_RULES_KEY, reminderRulesFrom, leadOf } from '../src/v2/reminderWords.js';
import { ensureHouseholdLists, householdBotApps, templateLists, loadListItems, expandAdds } from '../src/v2/householdTemplate.js';
import { botPromptLines } from '../src/v2/botPrompt.js';
import { botOpLevel, botRoleAllows, scopeCatalogueToRole, roleHintsFor } from '../src/v2/botOpMap.js';
import { listsGateRules } from '../src/v2/circleGate.js';
import { opDescription } from '../src/v2/opDescriptions.js';
import { createPageEntries, createToolboxPages, TOOLBOX_PAGE_PORT } from '../src/v2/toolboxPages.js';
import { makeToolboxOps, toolPicturesFor, toolboxListLine,toolboxGateRule, toolboxHelpLines, toolboxWelcomeLine, toolboxRefusalText, makeToolCallEntry, doorTakenWords, makeChoiceKeeper, toolChoicesReply, makePickThing, makeMoreThings, toolChoiceGateRule, choiceThreadOf } from '../src/v2/toolboxes.js';
import { wrapCallSkillWithEgressGate, isExternalEgressOp } from '../src/core/agent/egressGate.js';   // what leaves for a toolbox, and its record   // a circle's toolboxes (L1035): the key from the operator's config
import { toolsManifest } from '../src/v2/toolsManifest.js';
import { multiplexBridges } from '../src/v2/doorBridges.js';
import { turnLogFor } from '../src/v2/turnLog.js';
import { buildAssistantLlm } from '../src/telegram/assistantLlm.js';
import { createDoorCatalogue } from '../src/assistant/assistantCatalogue.js';
import { ASSISTANT_APPS_PARAM_KEY } from '../src/v2/assistantApps.js';

import { EventLog } from '../src/eventLog.js';
import { fileKeyValueStorage } from '../src/v2/eventLogPersistence.js';
import { besidePersistDb } from '../src/household/persist.js';
import { boxStores, boxAgentVaultFile, vaultFilesMissing, BOX_REGISTRY_DIR, startFailures, markBoxStarted, startBackoffMs, failureIsPermanent, BOX_START_FAILURES_BEFORE_HOLD } from '../src/v2/boxStorage.js';
import { resolveVaultPassphrase } from '../src/v2/boxVaultPassphrase.js';
import { retentionFromDays } from '../src/v2/retentionPref.js';
import { stashEnrollOffer, consumeEnrollOffer, consumeCircleEntry, openOfferPersonas, pickByNames, enrolPickArgs, pickPrimary } from '../src/v2/enrollOffer.js';
import { takeUpPoint } from '../src/v2/connectionPoints.js';
import { primeCircleSecurity, announceCircleAddresses, presenceCircleIds } from '../src/v2/circleSecurityPriming.js';
import { createPresenceRounds } from '../src/v2/presenceRounds.js';
import { registerCircleAddressesOnRelays, unregisterCircleAddressesOnRelays } from '../src/v2/circleAddressRegistration.js';
import { makePeerRouter } from '../src/core/handlers/peerRouter.js';
import { createFileBlobStore, sealedBlobStore } from '../src/v2/attachmentBlobStore.js';
import { BOX_CIRCLE_FILES_MAX_BYTES } from '../src/v2/circleMediaFan.js';
import { installBoxSignatureEquation, installBoxSigning } from '../src/v2/signatureEquations.js';
import { pullCircleLanes } from '../src/v2/circleLanes.js';
import { runStartQueue, startQueueSiblings } from '../src/v2/startQueue.js';
import { createNodeFsBackend } from '@onderling/pseudo-pod/node';
import { createContactThreadChannel } from '../src/v2/contactThreadChannel.js';
import { blockedFirst } from '../src/v2/directDoors.js';
import { createContactDmStore } from '../src/v2/contactDmStore.js';
import { buildInboundWiring, inboundRefusal } from '../src/v2/inboundWiring.js';
import { shareDisclosureToCircle } from '../src/core/handlers/personaPropsUpdate.js';
import { announceOwnCircleAddress } from '../src/v2/circleAddressAnnounce.js';
import { makeSendGroupRedeemRequest, relayMayCome } from '../src/core/handlers/groupRedeem.js';
import { createPairRoster } from '../src/v2/pairRoster.js';
import { makeCircleReachable } from '../src/v2/householdRosterPairing.js';
import { makeCircleGroupsIndex, makeCircleMembraneOpts } from '../src/v2/circleMembrane.js';
import { applyRulesUpdates, preservedRulesStatementsFor } from '../src/v2/rulesUpdateLane.js';
import { makeCirclePolicyLane, membersOfViaSkill } from '../src/v2/policyUpdateLane.js';
import { createCirclePolicyStore, localStoragePolicyIo } from '../src/v2/circlePolicyStore.js';
import { sealBoardWrites } from '../src/v2/sealedBoardCall.js';
import { makeGovernanceRail } from '../src/v2/governanceAppWiring.js';
import { runPendingForget } from '../src/v2/enrolForgets.js';
import { claimAtStart } from '../src/v2/primaryDevice.js';
import { renamedFrom } from '@onderling-app/pinboard/lib/moveRenamedStore';
import { scrubSecrets } from '@onderling/logger';

// No credential leaves this process in a console line either (the container's log): an error printed whole prints its
// message, and a fetch error's message is the request URL, with a bot's token in it.
for (const level of ['log', 'info', 'warn', 'error']) {
  const write = console[level].bind(console);
  console[level] = (...args) => write(...args.map((a) => (typeof a === 'string' ? scrubSecrets(a)
    : a instanceof Error ? scrubSecrets(a.stack ?? a.message) : a)));
}

const { values } = parseArgs({ options: {
  'data-dir':   { type: 'string',  default: path.join(homedir(), '.basis-device') },
  // The door's language; the box's .env sets it as ASSISTANT_LANG (roles/assistant.yml).
  lang:         { type: 'string',  default: process.env.ASSISTANT_LANG || 'nl' },
  'walk-log':   { type: 'string' },
  // Whether conversation turns go into the walk log: off (default) · redacted · full.
  'walk-log-turns': { type: 'string' },
  'show-offer': { type: 'boolean', default: false },
  enrol:        { type: 'boolean', default: false },
  // --enrol only: which of the person's personas this box holds (by name or id, repeatable), and whether the general
  // persona comes too — the shells' picker, on a command line. Without them a terminal asks; a pipe takes the default.
  persona:      { type: 'string', multiple: true },
  'no-general': { type: 'boolean', default: false },
} });

const dataDir = path.resolve(values['data-dir']);
mkdirSync(dataDir, { recursive: true });
await initLocalisation({ lng: values.lang });

const relayUrl = (process.env.ONDERLING_RELAY_URL ?? '').trim();
const appUrl   = (process.env.BASIS_APP_URL ?? '').trim();
// A screen's offer (`/scherm`) arrives on the peer router, which is up before the door that answers it exists.
const screenOffer = { handle: null };
// …and so does a companion's grant (its owner let this bot put agenda files there), before the bot keeps grants.
const companionGrantDoor = { accept: null };
// …and a linked person's device revocation (the root's tombstone), before the identity link that keeps it exists; the
// inbox door, composed early too, checks a linked person's turn with the same identity link, once it is there.
const linkRevokeDoor = { handle: null };
const linkedTurn = { verify: null };

/** The vault key: the environment if set, else one generated once beside the vault — the machine that
 *  runs unattended holds it, which is the same trust as the disk the vault itself is on. */
// The vault passphrase comes from the environment, never a file in the backed-up data directory (boxVaultPassphrase.js).
// Resolved once, before any vault opens: a misconfigured box stops here, before it writes anything.
let vaultPass = null;
try {
  vaultPass = resolveVaultPassphrase({ env: process.env, dataDir, log: (l) => console.warn(l) });
} catch (err) {
  console.error(`[device-runner] ${err?.message ?? err}`);
  process.exit(1);
}
function vaultPassphrase() { return vaultPass; }

/** The prompt-cache secret, made once beside the vault: the model provider derives each person's own cache salt from it,
 *  so the household's calls reuse their prompt's head without anyone sharing a cache with anyone else. */
function promptCacheSecret() {
  const f = path.join(dataDir, 'prompt-cache.secret');
  if (!existsSync(f)) writeFileSync(f, randomBytes(32).toString('base64'), { mode: 0o600 });
  return readFileSync(f, 'utf8').trim();
}

// A VAULT FILE MISSING BESIDE OTHER STATE is a loss, not a first start (L1115): a partly restored backup or an unmounted
// folder would read as "nothing stored" and mint new keys over the household. Said, counted, and the box stops.
const failedStarts = startFailures(dataDir);
/** What to do, in words that name a step that works (the enrol runs only on an EMPTY data folder: it is a first start). */
const WAY_OUT = `Fix the data folder (put the missing or damaged file back, or mount the right folder), or start the box over from the phrase: stop the container, move ${dataDir} aside (keep it), and run the enrol (--enrol) on an empty folder; its circles come back from the members.`;
/** One line on the bot's admin line, when the box knows its token and its admin (no agent runs: one plain Bot API call). */
async function tellAdmin(count, held) {
  const token = String(process.env.TG_BOT_TOKEN ?? '').trim(); const admin = String(process.env.TG_ADMIN_UID ?? '').trim();
  if (!token || !admin || typeof fetch !== 'function') return;
  const root = (String(process.env.ONDERLING_TELEGRAM_API_ROOT ?? '').trim() || 'https://api.telegram.org').replace(/\/+$/, '');
  const text = t(held ? 'circle.bot.box_stopped_trying' : 'circle.bot.box_cannot_start', { count });
  try { await fetch(`${root}/bot${token}/sendMessage`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat_id: admin, text }), signal: AbortSignal.timeout?.(10_000) }); } catch { /* the log says it either way */ }
}
/**
 * A start that could not read its keys (L1115): said with the run's count. It backs off (minutes, then hours) before it
 * exits for the container's restart, so a cause that passes by itself is retried without a tight loop. Only a key that
 * fails to DECRYPT, after `BOX_START_FAILURES_BEFORE_HOLD` in the window, HOLDS: says so once and stays up, idle. The
 * admin line hears it once at the third failure and once at the hold. The enrol never counts.
 */
async function stopOnUnreadable(line, what, { permanent = false } = {}) {
  if (values.enrol) { console.error(`${line} The enrol runs on an empty data folder: ${WAY_OUT}`); process.exit(1); }
  const run = failedStarts.note(what);
  console.error(`${line} Failed starts in a row: ${run.count}, since ${run.since}. ${WAY_OUT}`);
  const hold = permanent && run.count >= Number(BOX_START_FAILURES_BEFORE_HOLD);
  if (hold || run.count === Number(BOX_START_FAILURES_BEFORE_HOLD)) await tellAdmin(run.count, hold);
  if (hold) {
    console.error(`device-runner: STOPPED TRYING after ${run.count} starts that could not decrypt this box's keys: that does not pass by itself. Nothing was changed and nothing runs. ${WAY_OUT} Then restart the container. Waiting.`);
    // stay up, idle: the container's restart policy would otherwise loop. ONE timeout, the longest a timer takes (about
    // 24 days), no clock: when it ends the box exits once, restarts, counts one more and holds again
    await new Promise((resolve) => { setTimeout(resolve, 2 ** 31 - 1); });
  } else {
    const wait = startBackoffMs(run.count);
    console.error(`device-runner: trying again in ${Math.round(wait / 60_000)} minute(s).`);
    await new Promise((resolve) => { setTimeout(resolve, wait); });
  }
  process.exit(1);
}
{
  const missing = vaultFilesMissing(dataDir, existsSync, (d) => (existsSync(d) ? readdirSync(d) : []));
  if (missing.length) {
    await stopOnUnreadable(`device-runner: ${missing.join(' and ')} is missing in ${dataDir}, a folder that ran a box before; nothing was changed. Stopping.`, 'vault-file-missing');
  }
}
const vault = new VaultNodeFs(path.join(dataDir, 'vault.json'), vaultPassphrase());
// The CHAT-side vault, durable, because on a box there is no browser storage to fall back to.
//
// Without this the factory falls back to a MEMORY vault (`makeBrowserVault` has no `localStorage` here),
// and this device forgets, every restart, everything that lives on the chat side: the delegation blob
// that says which device it is, and — since content became sealed at rest — the key its own stored items
// are sealed under. A box is the one device that is expected to run for months untouched, so it is the
// worst possible host for a vault that only exists until the process does.
const chatVault = new VaultNodeFs(path.join(dataDir, 'chat-vault.json'), vaultPassphrase());

// The content this shell composes — named once, because the enrol ceremony needs the list: an install
// that booted unenrolled first (every box does; the service starts before anyone can enrol it) holds the
// content of a throwaway identity, and that content does not carry over.
const contentPaths = {
  registry:  path.join(dataDir, BOX_REGISTRY_DIR),   // its rows also say "this folder ran a box" (vaultFilesMissing)
  pinboard:     path.join(dataDir, 'pinboard-items.json'),
  household: path.join(dataDir, 'household-items.json'),
  tasks:     path.join(dataDir, 'tasks-items.json'),
  settings:  path.join(dataDir, 'settings.json'),
  outbox:    path.join(dataDir, 'outbox.json'),
  push:      path.join(dataDir, 'push-device.json'),   // push subscriptions: this device's own, never synced
};
// The stores that are not item stores — the device log, the contact DM state, the circle policy — sealed at rest
// like the item stores, composed once in `boxStores` (the at-rest test uses the same function).
const stores = boxStores(dataDir);
contentPaths.deviceLog = stores.paths.deviceLog;
contentPaths.contactDm = stores.paths.contactDm;
// Every other vault the agent makes for itself (the in-process agents' identities, history keys, trust registries,
// agent tokens): one sealed file each, here. Without them each was a MEMORY vault (no localStorage on a box), so the
// in-process agents minted new keys and the history keys were forgotten on every restart.
contentPaths.agentVaults = path.join(dataDir, 'agent-vaults');
const agentVaultFor = (prefix) => {
  mkdirSync(contentPaths.agentVaults, { recursive: true });
  return new VaultNodeFs(path.join(contentPaths.agentVaults, boxAgentVaultFile(prefix)), vaultPassphrase());
};
// The device log is the record every lane rides: a device that forgets it on restart would re-admit a connection
// its owner revoked, and would come back to its circles as if it had never been in them. It is SEALED, so the agent
// hydrates it (`deviceLogIo`) the moment its content key exists and before anything appends — as on web.
const deviceLog = new EventLog({ initial: [], muted: [] });

// Where an add-a-device offer waits between the enrol ceremony and the next start — the node shape of
// what the shells keep in plain storage. Public data (the offer grants nothing without the phrase).
const offerStash = fileKeyValueStorage(path.join(dataDir, 'enroll-offer.json'));

// ── FINISH A CEREMONY'S CLEAR, if one is owed (web ≡ mobile ≡ box: the same note, read at each boot) ──────
// `--enrol` leaves a `forget-pending` note in the vault rather than sweeping inline, so every shell clears by
// one path and the one a person walks is the one a walk can prove. Before the agent, so nothing has opened a
// store yet. This shell supplies only the translation: a shared store name → one of THIS disk's paths. A name
// it does not know is a no-op, so the blast radius is exactly `contentPaths` — the vault and the offer stash
// are not in that object and cannot be reached from here even by mistake.
{
  const boxPathFor = {
    [storageName('agentRegistry')]: contentPaths.registry,
    [storageName('deviceLog')]: [contentPaths.deviceLog, path.join(dataDir, 'device-log.json')],   // + the plain file a box kept before
    [storageName('contactDms')]: contentPaths.contactDm,
    [storageName('ownDevices')]: stores.paths.ownDevices,
    [storageName('outbox')]: contentPaths.outbox,
    [storageName('outboxSeen')]: besidePersistDb({ path: contentPaths.outbox }, 'seen-inbound').path,
    [storageName('pushDevice')]: contentPaths.push,
    [storageName('settings')]: contentPaths.settings,
    [storageName('pinboard')]: contentPaths.pinboard,
    // the pinboard store under its name before the rename (the forget names that twin too)
    [renamedFrom({ dbName: storageName('pinboard') }).dbName]: renamedFrom({ path: contentPaths.pinboard }).path,
    [storageName('household')]: contentPaths.household,
    [storageName('tasks')]: contentPaths.tasks,
  };
  // THE SIGNATURE CHECK: node:crypto behind the one strict rule (taken only if it agrees on the edge-case vectors and on an
  // honest and a tampered signature; else tweetnacl stays). Before any store is read, so every check of this run is the fast one.
  { const eq = await installBoxSignatureEquation(nodeCrypto); console.info(`[security] signature equation: ${eq.ok ? eq.name : `tweetnacl (${eq.reason})`}`); }
  { const sg = installBoxSigning(nodeCrypto); console.info(`[security] signing: ${sg.ok ? sg.name : `tweetnacl (${sg.reason})`}`); }
  // Secretbox stays tweetnacl here: node:crypto offers no XSalsa20-Poly1305 (core `useSecretbox`; the phone installs libsodium).
  console.info('[security] secretbox: tweetnacl (node:crypto has no XSalsa20-Poly1305)');
  try {
    const forgot = await runPendingForget({
      markerVault: vault,
      shell: {
        dropStore: (name) => {
          const p = boxPathFor[name];
          if (!p) return;                                  // a store only the painting shells have
          for (const one of [].concat(p)) rmSync(one, { recursive: true, force: true });   // a throw counts as a refusal: the note stays
        },
        dropKey: () => {},                                  // no flat key-value store: settings are a file
      },
    });
    if (forgot.ran) console.log(`device-runner: forgot the throwaway self — ${forgot.stores} store(s)`
      + `${forgot.failed ? `, ${forgot.failed} refused (the note stays; the next start retries)` : ''}`);
  } catch { /* a clear that cannot run never blocks a start */ }
}

// EVERYTHING A SHELL KEEPS, this device keeps — on disk, under the data dir, sealed like the shells seal
// it. Until 2026-09-14 only the household items and the log were kept; the registry (which circles this
// device is in, which devices the person has), the item store (rosters, contacts, the trail) and the
// settings were memory, and a restart — every deploy of a box — came back to no circles at all. The
// same descriptors the web app passes, with a file where it has an IndexedDB store.
// A household bot's install (a function profile) runs its tasks engine in its household circle, so a task on one of its
// lists is the engine's — one store per circle. A person's node keeps its tasks where they are. (The profile record is
// only readable once the agent is up, so this reads the install's own input; the door below reads the record.)
const botInstall = String(process.env.ONDERLING_PROFILE_KIND ?? '').trim() === 'function';
const circleWrite = { fn: null };
const ownStoreOnDisk = { ref: null };
const itemLanded = { fn: null };
// A hidden mark set on another device of the person lands here (a contact row on the own-devices lane) and the log says
// so, once per mark — the one way a walk (and a reader of this box's log) can see that "hidden on the phone" reached the box.
const hiddenSaid = new Map();
const hiddenLanded = (item) => {
  if (item?.type !== 'contact' || !Number.isFinite(item.hiddenAt) || hiddenSaid.get(item.id) === item.hiddenAt) return;
  hiddenSaid.set(item.id, item.hiddenAt);
  walkLog({ kind: 'contact-hidden', contactId: String(item.webid).slice(0, 12), hidden: item.hidden === true });
};
// What a write is made for while a planned row runs (`{ intention: <row> }`), ambient across the row's awaits: the
// stores stamp it on what the row writes, and no host's change feed hands such a write on.
const writeOrigin = new AsyncLocalStorage();
const modelWatch = { ref: null };   // the model route's watch, made once the admin can be reached
// DATA THIS BOX KEEPS BUT CANNOT READ: a store that could not read what it holds keeps it and refuses every save over
// it. The box has no screen: the one shared notice goes to its log, in words, each time the list changes (an operator
// page will show it later). Listening before the agent builds its stores, which is when they read.
onNotReadableChange((list) => {
  const notice = storeNoticeView(list, t);
  if (notice) console.warn(`device-runner: ${notice.text} ${notice.cost} (${list.length} store(s))`);   // log-content-ok: the box's own notice
});
// the router's per-transport addresses of the peers this box reaches: in memory (the send path fills it as it reaches
// them; the box keeps no contacts roster to seal), handed to the agent, which attaches it
const boxPeerGraph = new PeerGraph();
// a circle's files on disk (one file per key under the data dir), sealed at rest with the device's content key, within
// a total on the disk: over it the oldest kept file goes first
const boxCircleFiles = sealedBlobStore(createFileBlobStore({ dir: path.join(dataDir, 'circle-files'), maxTotalBytes: BOX_CIRCLE_FILES_MAX_BYTES }));
// WHO SHARES A CIRCLE WITH WHOM, as web and mobile keep it: filled by the members read at boot and at a join
// (`bindCircleAddressKeysFor`) and when a membership lands (`reindexCircle`). Without it a co-member who is not a contact
// is a stranger to the box: refused its person-key chain, and a direct message to them rides only this box's relay.
const circleGroupsIndex = makeCircleGroupsIndex();
// THE BOX'S HISTORY MIRROR (backing up a box is backing up an agent): the device log's record and the thread rows'
// settings into a sealed folder on the shelf, hydrated back by a box enrolled again from the phrase (`boxHistory.js`;
// deploy/box/README.md says how the folder is put back). The thread rows' store is built once the content key exists
// (after the boot) and shared with the door's threads; a restore that put rows back has the door read them again. A
// box without a door holds no rows in memory: `reload` is then never set, and nothing needs to read them again.
const threadRows = (() => { let resolve; const promise = new Promise((r) => { resolve = r; }); return { promise, resolve, reload: null }; })();
const boxHistory = boxHistoryComposition({
  dataDir,
  threads: () => threadRows.promise,
  onRestored: () => threadRows.reload?.(),
});
const agent = await createRealHouseholdAgent({
  ...boxHistory.agentOpts,
  // THE INBOUND MEMBRANE, composed as web and mobile compose it (one fragment). The box holds no person's choices (no
  // override store: no chat-off, no "agents may contact me") and no circle policy store, so it blocks nothing today;
  // composed all the same, so the day it holds either, the gate reads it with no new wiring.
  secureAgentOpts: makeCircleMembraneOpts({ overrideStore: { get: async () => null }, groupsIndex: circleGroupsIndex }),
  circlesForPeer: (addr) => circleGroupsIndex.groupsFor(addr),
  peerGraph: () => boxPeerGraph,
  // WHICH RELAY EACH CIRCLE RIDES: on a box, the one it is on (every circle it holds is reached there, as its
  // registration below says). The agent reopens a persona's own socket at that point after a restart: a box holding a
  // persona's circle (every device of the person is in every circle of the person) is otherwise silent there.
  circlePointsFor: () => (relayUrl ? [relayUrl] : []),
  // …and its door holds the bot's map at the gate: an op off the map is refused, an admin's op needs the admin.
  // an item it holds changed — its own write, or one that landed from a member: the change feed (bound below)
  onCircleWrite: (circleId, item, removedId) => circleWrite.fn?.(circleId, item, removedId),
  onItemLanded: (circleId, item) => { hiddenLanded(item); return itemLanded.fn?.(circleId, item); },
  // a refused token, in the walk log (op · reason · grants folded · ms since boot; never the key or args) — L196's
  // "Token has been revoked" names itself here the next time it happens (the log is defined below; called after boot)
  onTokenDenied: (e) => walkLog({ kind: 'token-refused', ...e }),
  writeOrigin: () => writeOrigin.getStore() ?? null,
  // which roster read a call is inside, so a read asked from inside its own run is refused rather than awaited forever
  rosterReadContext: new AsyncLocalStorage(),
  ...(botInstall ? { ...HOUSEHOLD_BOT_STORE_OPTS, doorOpLevel: botOpLevel, doorRoleAllows: botRoleAllows, trustOwnGrants: true,
    // other agents' calls: a screen's (each demands a token), and the one call a linked person's app makes without a
    // token — its device statement is the authority, checked by the identity link before anything (`identity-link.companion`)
    acceptPeerSkillCalls: { ...SCREEN_CALL_BUDGET, alsoSkills: [LINKED_COMPANION_OP] } } : {}),
  // the person's own store, sealed on disk (the own-devices scope): ONE per node — the calendar's own appointments
  // and the planned book read the same one, and it reaches the person's other devices
  ownStore: () => (ownStoreOnDisk.ref ??= (async () => createOwnDevicesStore({ dataSource: await stores.ownDevicesSource() }))()),
  ownerRootVault: vault,
  chatVault,
  vaultFor: agentVaultFor,
  registryBackend: createNodeFsBackend({ dir: contentPaths.registry }),
  pinboardPersistDb:     { path: contentPaths.pinboard },
  householdPersistDb: { path: contentPaths.household },
  tasksPersistDb:     { path: contentPaths.tasks },
  settingsPersistDb:  { path: contentPaths.settings },
  outboxPersistDb:    { path: contentPaths.outbox },
  pinboardPushPersistDb: { path: contentPaths.push },
  deviceLog,
  deviceLogIo: stores.deviceLogIo,
  // The lists' default table (and basis's) speak through this translator: a reply to Telegram is a sentence,
  // not a locale key.
  t,
  seedDemoData: false,
  seedHousehold: false,
  enrollOfferStorage: offerStash,
}).catch(async (err) => {
  // THE CONTENT KEY COULD NOT BE READ (L1115): nothing was minted or written. Said in the log in words, and the box stops
  // so its service manager starts it again: a read that failed once may pass at the next start (the shells' "try again").
  if (bootFailureNotice(err)?.retry) {
    const what = String(err?.what ?? err?.cause?.what ?? 'key');
    await stopOnUnreadable(`device-runner: a key on this box could not be read (${what}); nothing was changed. Stopping.`, what, { permanent: failureIsPermanent(err) });
  }
  throw err;
});
agent._circleGroupsIndex = circleGroupsIndex;   // the roster reads fill it (householdRosterPairing)
threadRows.resolve(dataSourceRowStore(await stores.botThreadsSource()));
// The device log's windows from the register (the agent hydrated it at boot), as web and mobile apply them: the
// windowed classes — the bot's turns with each person among them (chat class) — age out on this device's chat window.
try { deviceLog.setRetention(retentionFromDays(agent.getParamValue?.('retention.chatDays'))); } catch { /* the defaults stand */ }
// `ctx` carries a door's person (`{caller}`) to the host gate — dropping it here would run every door call as the owner.
// THE EGRESS GATE (L1035): a call to an app that reaches outside (its manifest declares the host '@placed') passes it:
// exactly a toolbox's tool and its input leave, a toolbox that is not on is refused before the call, and every call is
// recorded on this box (who, which toolbox, which tool, how it ended; never the words). `ctx` travels on.
let toolboxesRef = null;
// A BOARD WRITE INTO A SEALED CIRCLE IS REFUSED HERE: the box builds no circle key producer, so it cannot seal one, and
// it is never stored in plain text (web and phone seal at this same place).
const boardCall = sealBoardWrites((app, op, args, ctx) => agent.callSkill(app, op, args, ctx), {
  policyOf: (cid) => createCirclePolicyStore(localStoragePolicyIo(stores.circlePolicyKv)).get(cid), t: (key) => t(key),
});
const callSkill = wrapCallSkillWithEgressGate(boardCall, {
  isExternalEgress: (app, op) => isExternalEgressOp(app, op),
  toolCall: {
    isOn: async (name) => Boolean(await toolboxesRef?.isOn?.(name)),
    record: (r) => { try { deviceLog.append(makeToolCallEntry(r)); } catch { /* the record never breaks a call */ } },
  },
});
// A household bot's companion is not configured here: the person linked as its admin hands it the companion's card
// from their app, in the same act as granting it the agenda files there (`identity-link.companion`, below).

// The walk log — one JSON line per event, so a run can be read afterwards rather than retold.
// `--walk-log` names a FILE (stamped before its extension) or a DIRECTORY (a trailing slash, or one that
// exists) — the box says "/data/assistant/walks/", and the file goes in it under the runner's own name.
// The directory is made: a log whose directory is missing is a log that is never written.
const stamp = new Date().toISOString().replace(/[:.]/g, '-').replace('T', '_').slice(0, 19);
const walkLogFile = (() => {
  const given = values['walk-log'];
  if (!given) return path.join(dataDir, `walk-log-${stamp}.jsonl`);
  const isDir = /[\\/]$/.test(given) || (existsSync(given) && statSync(given).isDirectory());
  if (isDir) return path.join(given, `walk-log-${stamp}.jsonl`);
  return /\.jsonl$/.test(given) ? given.replace(/\.jsonl$/, `-${stamp}.jsonl`) : `${given}-${stamp}.jsonl`;
})();
try { mkdirSync(path.dirname(walkLogFile), { recursive: true }); } catch { /* said below, once, if the first write fails */ }
// No credential is written: a line that carries an error's message carries a fetch's URL, and a bot's URL its token.
const walkLog = (entry) => { try { appendFileSync(walkLogFile, scrubSecrets(JSON.stringify(entry)) + '\n'); } catch { /* the log is not the product */ } };

// ── The add-a-device offer ──────────────────────────────────────────────────────────────────────
// Box-first: this machine is set up first and then hands its owner's next device the context it
// cannot derive from the recovery phrase — which circles, and where to reach a sibling. The offer is
// public by design: holding it grants nothing, because enrolling still takes the phrase.
async function printEnrollOffer() {
  const built = await callSkill('household', 'buildEnrollOffer', relayUrl ? { relayUrl } : {}).catch((e) => ({ error: String(e?.message ?? e) }));
  if (built?.error === 'no-recovery-seal') {
    console.log('device-runner: this device cannot introduce a new one — it was added before the recovery seal existed.');
    console.log('  Run a phrase ceremony on it once (--enroll with the recovery phrase), then show the offer again.');
    return;
  }
  if (!built?.ok || !built.uri) {
    console.log(`device-runner: no offer to show yet — ${built?.reason ?? built?.error ?? 'this device is in no circles'}.`);
    console.log('  An offer names the circles a new device should pick up. Join or create one first.');
    return;
  }
  console.log('\n  Add another device — scan this code, or open the link, then type your recovery phrase there:\n');
  console.log(`    ${built.uri}`);
  if (appUrl) {
    const { enrollOfferLink } = await import('../src/v2/enrollOffer.js');
    const link = enrollOfferLink(appUrl, built.uri);
    if (link.ok) console.log(`    ${link.link}`);
  }
  console.log('');
}

if (values['show-offer']) { await printEnrollOffer(); process.exit(0); }

// ── The enrol ceremony, phone-first ─────────────────────────────────────────────────────────────
// The phone already has the circles and shows an add-a-device offer. Run ONCE with `--enrol`: the offer
// is pasted (stashed for the next start — public data), the phrase is typed (used for the ceremony and
// never written anywhere), and the process exits. The next ordinary start consumes the offer the way
// both shells do after a scanned one. Two lines on stdin, in this order, so a pipe can drive it too.
async function enrolOnce() {
  const { createInterface } = await import('node:readline/promises');
  const tty = process.stdin.isTTY === true;
  const rl = createInterface({ input: process.stdin, output: tty ? process.stdout : undefined, terminal: tty });
  const ask = async (label, { hidden = false } = {}) => {
    if (!tty) { const line = (await rl[Symbol.asyncIterator]().next()).value; return String(line ?? '').trim(); }
    if (hidden) {
      // Echo off for the phrase: the readline writes nothing while the person types it.
      const orig = rl._writeToOutput;
      rl._writeToOutput = () => {};
      process.stdout.write(label);
      const line = await rl.question('');
      rl._writeToOutput = orig;
      process.stdout.write('\n');
      return String(line ?? '').trim();
    }
    return String((await rl.question(label)) ?? '').trim();
  };
  try {
    // An install enrols ONCE. Its vault is re-keyed to the enrolled root at the ceremony, so a second
    // ceremony in the same data dir cannot open it ("wrong unlock secret") — and after a replace
    // ceremony on the owner's new phone this device IS the retired one: its keys are gone from every
    // roster. The way back is a fresh data dir; its contact threads are on the owner's other devices by
    // the fan. Said here, before the phrase is asked for.
    if (agent.isEnrolledDevice?.()) {
      console.error('device-runner: this install is already an enrolled device. To enrol it again (after a replace ceremony on');
      console.error('  your new phone, say), start it with a fresh --data-dir; the old one keeps its threads sealed, and your');
      console.error('  other devices hold them anyway.');
      return 2;
    }
    const offerLine = await ask('The offer from your phone (onderling-enroll://… or the link): ');
    const stashed = await stashEnrollOffer(offerStash, offerLine);
    if (!stashed.ok) { console.error(`device-runner: that is not an add-a-device offer (${stashed.reason}).`); return 2; }
    const mnemonic = await ask('Your recovery phrase (24 words, not shown): ', { hidden: true });
    // WHICH SELVES this box holds — the offer names the person's personas, sealed to the phrase just typed (the shells'
    // picker): --persona / --no-general, else a pick on a terminal, else (a pipe) the general persona only, as before.
    const listed = openOfferPersonas(offerLine, mnemonic);
    let names = values.persona ?? [];
    if (!names.length && !values['no-general'] && tty && listed.length) {
      console.log('Which of your selves does this box hold?');
      console.log('  0) you (the general persona)');
      listed.forEach((p, i) => console.log(`  ${i + 1}) ${p.name ?? p.id}`));
      const picked = (await ask('Numbers, comma-separated [0]: ')).split(/[\s,]+/).filter(Boolean);
      const nums = picked.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= listed.length);
      names = nums.filter((n) => n > 0).map((n) => listed[n - 1].id);
      if (nums.length && !nums.includes(0)) values['no-general'] = true;
    }
    const pick = pickByNames(listed, names, { withDefault: !values['no-general'] });
    if (pick.unknown.length) {
      console.error(`device-runner: not enrolled — this offer names no persona called ${pick.unknown.map((n) => `"${n}"`).join(', ')}`
        + (listed.length ? ` (it names: ${listed.map((p) => p.name ?? p.id).join(', ')}).` : ' (it names none).'));
      return 2;
    }
    if (pick.refused === 'last-self') { console.error('device-runner: not enrolled — a box holds at least one self: name a --persona, or keep the general persona.'); return 2; }
    const r = await callSkill('household', 'enrollDevice', { mnemonic, label: 'box', ...enrolPickArgs(pick.state) });
    if (r?.ok) console.log(`device-runner: this box holds ${pick.state.withDefault ? 'you' : ''}${pick.state.withDefault && pick.state.personas.length ? ' and ' : ''}${pick.state.personas.map((id) => listed.find((p) => p.id === id)?.name ?? id).join(', ')} (it speaks as ${pickPrimary(pick.state) === 'default' ? 'you' : listed.find((p) => p.id === pickPrimary(pick.state))?.name ?? pickPrimary(pick.state)}).`);
    if (!r?.ok) {
      await offerStash.removeItem(storageName('enrollOffer')).catch(() => {});
      console.error(`device-runner: not enrolled — ${r?.outcome === 'invalid-phrase' ? 'that is not a valid recovery phrase' : (r?.error ?? 'the ceremony failed')}.`);
      return 2;
    }
    // This install was nobody's until now: it had booted unenrolled, as a throwaway profile of its own — the
    // way every box comes up, since the service starts before anyone can enrol it. What that identity kept
    // on this disk (its member map with itself in it, its registry record, its settings, held messages) is
    // not the person's, and the ceremony's vault reset has already dropped the content key it was sealed
    // under — left in place, the next boot would greet a former self in every circle and warn about rows it
    // cannot open. So the content starts empty; the vaults the ceremony wrote and the offer stash stay.
    //
    // The clear itself no longer happens HERE. The ceremony leaves a `forget-pending` note in the vault and
    // the runner's own start reads it — one path for all three shells, and the one a person actually walks. A
    // clear at the end of `--enrol` was fine for this shell (it is a separate CLI run) but not for the others,
    // where it hung off a button the walk never pressed; two shapes is how a walk proves one thing and a person
    // gets another. `restoreOwnerRoot` writes the note, with the throwaway self's circle ids on it.
    console.log(`device-runner: enrolled as device ${String(r.deviceId ?? '').slice(0, 12)}… for ${stashed.circles.length} circle(s).`);
    console.log('  Now start the runner as usual; on that start it joins the circles the offer names.');
    return 0;
  } finally { rl.close(); }
}
if (values.enrol) { process.exit(await enrolOnce()); }

// ── The wire ────────────────────────────────────────────────────────────────────────────────────
let contactChannel = null;
// The contact turns this node keeps (its 1:1 threads), composed with the wire; `/vergeet` reaches them through the door.
let contactDms = null;
// The bot's inbox door (a function profile only), late-bound: the contact channel is composed below, the door after it.
let inboxDoor = { bridge: null, feed: () => false };
// A function profile's inbox decides who gets in BEFORE it keeps a turn (createInboundAdmission): set once the door's
// admission exists; until then (and on a person's node) turns land as before.
let inboundAdmit = null;
// The person the inbox admitted behind a per-circle address (a threaded answer to the box's circle post leaves on it):
// set with the admission, on a function profile only. The door's membership question and the answer's landing ask it.
let admittedCoMemberOf = null;
let pairRoster = null;        // the pair roster for contacts (L105) — composed with the contact channel
// A household bot's circles (`/kring`): the join, the leave and "am I still in it" need the wire, composed below; the
// door that answers `/kring` comes after. A removal the membership lane folds reaches the bot's record through `removed`.
const circleSeams = { join: null, leave: null, stillIn: null, removed: null, landed: null, rosterChanged: null, reachable: null };
if (relayUrl) {
  // The durable home of 1:1 threads, file-backed so a restart is the same conversations. Same
  // constructor both shells use; only the backing differs, which is the whole of what a shell decides.
  const dmSource = await stores.contactDmSource().catch(() => null);
  // THE PAIR ROSTER (L105), composed as both shells compose it: the hidden two-member circle every written-to
  // contact gets, made on the first exchange from the circle mechanics — the redeem sender, the admitting side's
  // hook, the post-join reachability. The box did not speak it until 2026-09-19: a visitor's second message rode
  // the pair route to a per-circle address the box never registered (the shell-seams guard's first finding).
  // The redeem sender and the post-join step are composed further down — late-bound here, as on mobile.
  const pairSeams = { sendPeerRedeem: null, onJoined: null };
  const pendingPeerRedeems = new Map();
  pairRoster = createPairRoster({
    // who I am to a contact: its persona's webid when it is filed under one
    selfWebidOf: (personaId) => agent.personaWebid?.(personaId) ?? null,
    // a pair circle founded through the point: its invite waits for the creation to land here (as every shell composes it)
    createLanded: (cid) => agent.circleCreateLanded?.(cid) ?? true,
    // every self of this person (each persona's key): another of my selves on a pair roster is me, not a third
    ownAddresses: () => agent.ownAddresses?.() ?? [],
    selfWebid: agent.identity?.chat?.pubKey ?? agent.pubKey ?? agent.identity?.pubKey,
    callSkill,
    sendPeerRedeem: (...a) => (pairSeams.sendPeerRedeem ? pairSeams.sendPeerRedeem(...a) : Promise.reject(new Error('peer redeem not ready'))),
    circleAddressFor: (cid) => agent.circleAddressFor?.(cid) ?? null,
    signCircleLink: (cid, gid, addr) => agent.signCircleLink?.(cid, gid, addr) ?? null,
    onJoined: (a) => pairSeams.onJoined?.(a),
    announceOwn: (cid) => announceOwnCircleAddress({ agent, circleId: cid }),
    identityOf: (addr) => agent.identityOfAddress?.(addr) ?? addr,
    myHandle: async () => { try { return (await callSkill('pinboard', 'whoAmI', {}))?.handle ?? null; } catch { return null; } },
    relayUrl: () => relayUrl,
    // the lens (shell parity): the box founds a pair circle as any shell does and says what the persona discloses there
    shareRelease: (cid, personaId) => shareDisclosureToCircle({
      callSkill, emitMemberProps: (a) => agent.emitMemberProps?.(a), circleId: cid, personaId, lastShared: null, resealMediaForCircle: null,
    }),
  });
  contactChannel = createContactThreadChannel({
    // a receipt only to someone the person kept (a non-hidden contact, or a contact's other device)
    isKept: (id, to) => agent.isKeptContact?.(id, to) ?? false,
    // a contact filed under a persona talks to THAT persona — sent as it, nothing of the default along
    selfFor: (peerAddr) => agent.contactSelf?.(peerAddr) ?? null,
    pair: pairRoster,
    // a turn to a bot this person's identity is linked to (`/koppel`) carries this device's statement over it
    authFor: agent.linkedTurnAuth ?? null,
    // a first message from someone the person did not choose is a request, decided before anything is kept
    // On a function profile the membership question is the inbox's: a co-member counts only as the person it admitted.
    messageRequests: agent.messageRequests ? Object.freeze({ ...agent.messageRequests,
      isMember: (m) => (admittedCoMemberOf ? admittedCoMemberOf(m?.fromAddr).then((row) => row !== null) : agent.messageRequests.isMember?.(m) ?? false) }) : null,
    // A question about what the person offers, or an answer to one they asked: judged behind that door, and the way out.
    // Not on a function profile: its inbox decides who gets in after the channel, so a question would be on its list
    // before the sender was let in; its words go to the assistant as any message's.
    offeringAsks: (await agent.profileKind?.()) === 'function' ? null : (agent.offeringAsks ?? null),
    // what the door kept from the thread, counted in the walk log (the verdict only, never who)
    onDoor: ({ verdict }) => walkLog({ kind: 'message-request', verdict }),
    sendToPeer: (addr, payload, opts) => (opts ? agent.sendPeerMessage(addr, payload, opts) : agent.sendPeerMessage(addr, payload)),
    itemStore:  (contactDms = createContactDmStore({ dataSource: dmSource, localActor: 'me' })),
    identityOf: (addr) => agent.identityOfAddress?.(addr) ?? addr,
    // A contact the person hid (on any device — the mark rides the own-devices carry) who writes again comes
    // back: here that is the book row unhidden, so the carry says so on every device; the screens paint the
    // marker themselves when the turn reaches them. Hiding is Contacten only — the thread, the pair roster
    // and their circles never change, so this device stores the turn exactly as it would any other.
    isHidden: async (contactId) => {
      return contactRowNamed((await callSkill('pinboard', 'listContacts', {}))?.contacts, contactId)?.hidden === true;
    },
    onReturned: async (contactId) => {
      await callSkill('pinboard', 'setContactHidden', { webid: contactId, hidden: false });
      walkLog({ kind: 'contact-returned', contactId: String(contactId).slice(0, 12) });
    },
    // The first message to a contact carries the person's card; one that arrives (naming its sender) goes into the
    // book here — and the book carry names that person on the phone and the laptop (2026-09-21).
    myCard: async (personaId = null) => { try { return (await callSkill('pinboard', 'getContactShareQr', personaId ? { persona: personaId } : {}))?.payload ?? null; } catch { return null; } },
    onCard: async ({ contactId, card, persona = null }) => {
      const r = await callSkill('pinboard', 'addContactFromQr', { payload: card, ...(persona ? { persona } : {}) });
      walkLog({ kind: 'contact-card', contactId: String(contactId).slice(0, 12), name: r?.contact?.displayName ?? r?.contact?.handle ?? null });
    },
    localActor: 'me',
    // Direct messages are sealed to the PERSON's current key; an enrolled box holds it, handed over at enrol.
    sealFor: agent.contactSeal?.sealFor ?? null,
    openFor: agent.contactSeal?.openFor ?? null,
    // A turn that arrives here is meant for the PERSON, so it goes on to their other devices.
    // …and the log says where it went: per device of the person's, delivered, held for its presence,
    // or failed. A revoked device's fan lands nowhere, and the log is where that is legible.
    fanToOwnDevices: async (turn) => {
      const r = await agent.contactTurnFan(turn);
      walkLog({ kind: 'own-device-fan', attempted: r?.attempted ?? 0, outcomes: (r?.outcomes ?? []).map((o) => ({ ...o, to: String(o.to).slice(0, 12) })) });
      return r;
    },
  });

  // What a shell would repaint, this device only stores. Every reaction below is that substitution and
  // nothing more — if one of them starts making a decision, it belongs in the shared table instead.
  const govRail = agent.circleIdentityFor
    ? makeGovernanceRail({ eventLog: deviceLog, circleIdentityFor: agent.circleIdentityFor, myRef: '', callSkill, mayChain: agent.restoreMayChain ?? null })
    : null;
  // THE CIRCLE'S POLICY, folded here like on every shell (web ≡ mobile ≡ box). Nothing on this device reads the
  // posture today — but this is the always-on member a joiner catches up from, and after the governance lane's audit
  // window only a device that kept the winning statement can hand it over. So the box folds it and serves the head.
  const circlePolicyKv = stores.circlePolicyKv;
  const circlePolicyStore = createCirclePolicyStore(localStoragePolicyIo(circlePolicyKv));
  const circlePolicyLane = makeCirclePolicyLane({
    emitter: () => agent.emitPolicyUpdate ?? null,
    headStore: stores.policyHeadStore,
    readPolicy: (cid) => circlePolicyStore.get(cid),
    writePolicy: (cid, policy) => circlePolicyStore.update(cid, policy),
    membersOf: membersOfViaSkill(callSkill),   // the roster the receiver gate counts
  });
  // the lane is handed its rail at boot (web and phone alike): a content rail that finds a circle's kept settings changes
  // not known asks the lane, and a quiet start brings no settings statement that would make it apply by itself
  if (govRail) circlePolicyLane.useRail(govRail);
  // A landed governance statement may be a rules-update or a policy-update: fold it into this device's heads — the
  // same reaction for a catch-up batch and a live statement.
  const govChanged = (cid) => {
    if (!govRail) return;
    applyRulesUpdates({ rail: govRail, callSkill, circleId: cid, readPolicy: circlePolicyLane.readPolicy }).catch(() => {});
    circlePolicyLane.apply(cid, govRail)
      .then((r) => { if (r?.applied) walkLog({ kind: 'policy-applied', circleId: cid, version: r.version }); })
      .catch(() => {});
  };
  // the lane table's options; the table itself is built with the rest of the inbound table (`buildInboundWiring`, below)
  const laneOptions = {
    govRail,
    eventLog: deviceLog,
    // The durable heads a member offline past the audit window still needs: the rules and the policy.
    extraGovStatementsFor: async (cid) => [
      ...await preservedRulesStatementsFor({ callSkill, circleId: cid }),
      ...await circlePolicyLane.preserved(cid),
    ],
    on: {
      govChange: (cid) => govChanged(cid),
      // Nothing here asks a person whether to accept a big catch-up: there is no person at this
      // machine, and what it is catching up on is its owner's own circles. Allowing is therefore the
      // honest default rather than a silent refusal that would leave this device permanently behind —
      // but it is logged with its size, so an operator can see what it took.
      chatCatchUpOffer: ({ circleId, count, approxBytes, allow }) => {
        walkLog({ kind: 'catch-up', circleId, count, approxBytes });
        console.log(`device-runner: catching up ${count} message(s) in ${String(circleId).slice(0, 12)}… (~${(approxBytes / 1e6).toFixed(1)} MB)`);
        Promise.resolve(allow()).catch(() => {});
      },
      // a turn carried from a sibling lands as a direct one does: logged, and a person's message answered — here, when
      // this box is the person's primary (the profile address can land on the phone for a moment; the person is not dropped)
      ownDeviceTurn: makeCarriedTurnLanding({
        apply: (wire) => contactChannel.applyOwnDeviceTurn(wire),
        isPrimary: () => agent.primaryDevice?.isMine?.() === true,
        feed: (t) => inboxDoor.feed(t),
        log: walkLog,
      }),
      // A circle message landed. Nothing to paint — but said in the log, because "did the circle reach
      // this device" is the one question an operator (and the walk) has.
      chatLanded: ({ msgId, circleId, source }) => {
        walkLog({ kind: 'chat-landed', msgId, circleId, source: source ?? null });
        // …and a household bot answers in a circle it joined, when a member names it
        circleSeams.landed?.({ msgId, circleId });
      },
      // …and a catch-up that brought statements in (the pull at connect, the enrol consume's content pull).
      chatChange: (circleId) => walkLog({ kind: 'chat-change', circleId }),
      // A circle's roster changed: a household bot removed from a circle it joined lets go of that circle's content.
      membershipChange: (circleId) => { circleSeams.removed?.(circleId); circleSeams.rosterChanged?.(circleId); },
      // …and one it could NOT take: a pulled statement refused at the rail is dropped, and only a later
      // pull brings it back — said in the log with its reason, so "behind" is never a mystery.
      chatRefused: async ({ circleId, fromPeerAddr, reason, statement }) => {
        // With the roster as this device holds it at that moment: a refusal is almost always "the
        // author's address is not on the row yet", and the row says whether that is so.
        let roster = null;
        try {
          const r = await callSkill('pinboard', 'listGroupMembers', { groupId: circleId });
          roster = (r?.members ?? []).map((m) => ({ webid: String(m.webid).slice(0, 8), primary: m.circleAddress ? String(m.circleAddress).slice(0, 8) : null, set: (m.circleAddresses ?? []).map((a) => String(a).slice(0, 8)) }));
        } catch { roster = null; }
        let trail = null;
        try {
          const all = await callSkill('pinboard', 'listOpenRequests', { type: 'membership-redemption' });
          const items = Array.isArray(all?.items) ? all.items : (Array.isArray(all) ? all : []);
          trail = items.filter((it) => it?.source?.groupId === circleId).map((it) => ({ id: String(it.id).slice(0, 10), by: String(it.source?.redeemedBy ?? it.source?.confirmedBy ?? '').slice(0, 8), addr: it.source?.circleAddress ? String(it.source.circleAddress).slice(0, 8) : null, set: (it.source?.circleAddresses ?? []).map((p) => String(p?.address ?? p).slice(0, 8)), etag: it.etag ?? it._etag ?? null }));
        } catch { trail = null; }
        walkLog({ kind: 'chat-refused', circleId, from: String(fromPeerAddr).slice(0, 12), reason, author: String(statement?.body?.author ?? statement?.author ?? '').slice(0, 8), roster, trail });
      },
    },
  };

  // The thread is keyed by IDENTITY, as on both shells: a turn from a contact's person-key address or their
  // per-circle address lands in the same thread as one from their profile address — and the key this device
  // carries to its siblings is one they open too (2026-09-19: keyed by the wire address, the carried turn sat
  // on the maker's web app under a key its Contacten row never opened).
  const landTurn = ({ contactId: named, fromAddr, text, buttons, messageId, replyTo, ts, held, offeringAsk, offeringAnswer }) => {
    const contactId = named ?? agent.identityOfAddress?.(fromAddr) ?? fromAddr;   // (the channel names whose contact)
    return contactChannel.persistInbound({ contactId, fromAddr, text, buttons, messageId, replyTo, ts, held, offeringAsk, offeringAnswer })
      ?.then((r) => { if (!r?.deduped) walkLog({ kind: 'contact-turn', from: String(fromAddr).slice(0, 12), text }); return r; })
      ?.catch(() => { /* durability is best-effort, as in the shells */ });
  };
  // A person's MESSAGE (never a bot's reply: two bots must not answer each other) lands in the inbox like any other,
  // and on a function profile's node it then goes to the assistant.
  const landMessage = (m) => {
    const contactId = agent.identityOfAddress?.(m.fromAddr) ?? m.fromAddr;
    const toDoor = (extra = {}) => inboxDoor.feed({ contactId, fromAddr: m.fromAddr, text: m.text, admission: m.admission, messageId: m.messageId, ...(m.auth ? { auth: m.auth } : {}), ...extra });
    if (!inboundAdmit) {
      Promise.resolve(landTurn(m)).then((r) => { if (!r?.deduped) toDoor(); }).catch(() => {});
      return;
    }
    // Decided first, kept after: a stranger turned away leaves nothing here — told the reason once, then silence.
    (async () => {
      let linked = null;
      if (m.auth) { try { linked = linkedTurn.verify?.({ auth: m.auth, text: m.text, messageId: m.messageId }) ?? null; } catch { linked = null; } }
      const d = await inboundAdmit({ contactId, fromAddr: m.fromAddr, text: m.text, admission: m.admission, messageId: m.messageId,
        ...(linked?.ok === true && typeof linked.root === 'string' ? { linkedRoot: linked.root } : {}) });
      if (!d.admitted) { if (d.tell) toDoor({ preAdmission: { refused: d.reason } }); return; }
      const r = await landTurn(m);
      if (!r?.deduped) toDoor({ preAdmission: d.result });
    })().catch(() => {});
  };

  // Any other turn into a contact thread (a threaded answer to a post) meets the same admission a message meets, on a
  // function profile: decided first, kept only when admitted; a refusal is counted by the admission (never who).
  const admitThenLand = ({ contactId, fromAddr, text, messageId }, land) => {
    if (!inboundAdmit) return land();
    return inboundAdmit({ contactId: contactParts(contactId).webid, fromAddr, text, messageId })
      .then((d) => (d?.admitted ? land() : null))
      .catch(() => null);
  };

  // The redeem pair (the join's wire), as both shells wire it — here for the pair roster: the box founds or joins
  // the hidden two-member circle with a contact, and admits the contact into one it founded.
  const sendPeer = (addr, payload, opts) => (opts ? agent.sendPeerMessage(addr, payload, opts) : agent.sendPeerMessage(addr, payload));
  pairSeams.sendPeerRedeem = makeSendGroupRedeemRequest({
    sendPeer,
    joinPairFor: (gid) => agent.joinPairFor?.(gid) ?? null,   // what this self brings, signed by it, on the join
    circleSelfFor:   (gid) => agent.circleSelf?.(gid) ?? null,   // WHO joins: the circle's persona (its redeem leaves as it)
    profileKind:     () => agent.profileKind?.() ?? 'person',   // a bot's node says so; the admin decides what it means
    isPeerConnected: () => agent.isPeerReachable?.() ?? (agent.peer?.status === 'connected'),
    pendingMap:      pendingPeerRedeems,
    // this device's per-circle address on the redeem path, proven with its own key (source circle == the circle joined)
    circleAddressFor: (gid) => agent.circleAddressFor?.(gid) ?? null,
    signCircleAddress: (gid, addr) => agent.signCircleLink?.(gid, gid, addr) ?? null,
    memberProofFor: (gid, addr) => agent.memberProofFor?.(gid, addr) ?? null,
    // the box holds no pod session, so a pod-backed circle's redeem names no pod WebID: it joins without a pod grant
    podWebId: () => null,
    // the request to the invite's address may leave on the person key for this redeem (the send gate's invite exchange)
    inviteExchange: agent.inviteExchange ?? null,
    relayPending: relayMayCome(agent),   // no connection point at all: a join without a route is told at once
  });
  // After a join: presence in the new circle (the per-circle address on the relay, the announce) and the lanes'
  // catch-up — `registerCirclePresence` is defined below and runs at connect; a join later re-runs it for the one circle.
  pairSeams.onJoined = ({ circleId } = {}) => makeCircleReachable({
    agent, circleId,
    registerCirclePresence: (ids, o) => registerCirclePresence(ids, o),   // the shared step hands the joined circle over
    pullLanes: (cid) => pullCircleLanes(lanes.catchUps, cid, { callSkill }),
  });

  // …and the same presence for a circle the bot FOUNDS (the household's own, when someone is first invited into it)
  circleSeams.reachable = (circleId) => pairSeams.onJoined?.({ circleId });
  // A circle the household bot joins on its admin's word: the same join chain as the wizard and the pair roster, with
  // the rules accepted (the admin said yes to them), a fresh per-circle key, and a handle for that roster alone.
  circleSeams.join = async ({ inviteUri, handle, rulesAccepted }) => {
    const r = await joinCircleFromInvite({
      inviteUri, callSkill, sendPeerRedeem: pairSeams.sendPeerRedeem, handle, rulesAccepted, profileHandle: false,
      circleAddressFor: (cid) => agent.circleAddressFor?.(cid) ?? null,
      signCircleLink: (cid, gid, addr) => agent.signCircleLink?.(cid, gid, addr) ?? null,
      onJoined: (a) => pairSeams.onJoined?.(a),
    });
    // …and the bot says what it is, on its own row, in the same statement as its handle: the circle paints it a bot,
    // and a member's local assistant stays quiet for its name
    if (r?.ok && r.circleId) {
      const said = await agent.emitMemberProps?.({ circleIds: [r.circleId], props: { handle, kind: 'function' } }).catch(() => null);
      walkLog({ kind: 'circle-said-kind', circleId: String(r.circleId).slice(0, 12), ok: (said?.emitted ?? []).length > 0 || (said?.unchanged ?? []).length > 0 });
    }
    return r;
  };
  // …and leaves one: the leave statement, the members' keys unbound, the authorize snapshot dropped, the address off the relay
  circleSeams.leave = (circleId) => leaveCircleLocally({
    agent, callSkill, circleId,
    unregister: () => unregisterCircleAddressesOnRelays({ relays: agent.relays?.list?.() ?? [], relaysOf: (cid) => agent.relaysFor?.(cid) ?? null, circleIds: [circleId], circleAddressFor: (cid) => agent.circleAddressFor?.(cid) ?? null }),
  });
  // Still in it? Not when this device left it, and not when the circle's folded roster no longer carries this device's
  // per-circle address (an eviction the membership lane folded). A read that fails is not a removal.
  // `why` says which branch answered (a removal skipped as "still in" names its reason in the walk log).
  circleSeams.stillIn = async (circleId, why = null) => {
    const say = (reason, v) => { if (why) why.reason = reason; return v; };
    const mine = await callSkill('pinboard', 'listMyCircles', {}).catch(() => null);
    if ((mine?.left ?? []).includes(circleId)) return say('left', false);
    const me = agent.circleAddressFor?.(circleId) ?? null;
    const roster = await callSkill('pinboard', 'listGroupMembers', { groupId: circleId }).catch(() => null);
    const members = Array.isArray(roster?.members) ? roster.members : null;
    // the fold's verdict, shared: my ROW by my circle self — an evict removes it; my address not on it yet is not a removal
    const v = stillInCircle({ members, me, selfRef: agent.circleSelf?.(circleId)?.webid ?? agent.identity?.chat?.pubKey ?? null });
    if (v.reason === 'not-yet-addressed') announceCircleAddresses({ agent, circleIds: [circleId] }).catch(() => { /* the next connect announces */ });
    return say(v.reason, v.in);
  };

  // A CIRCLE'S FILES, kept as the shells keep them (Frits 2026-12-23: before the alpha): what a member fans lands in this
  // box's store under the data dir, sealed at rest like the shells' copies, and a member who missed a file asks; the box
  // answers for the files it holds, member-only, one asker once per key per few minutes. It is the device that is on
  // while the poster is away.
  //
  // THE INBOUND TABLE is the one web and mobile compose (src/v2/inboundWiring.js), so a check added there (the block
  // list, who may write, the refusal log) holds here too. Beside it stand only this box's own doors, below.
  const quiet = { info: () => {}, warn: console.warn, error: console.error, debug: () => {} };
  const { handlers: inbound, lanes } = buildInboundWiring({
    agent, callSkill, eventLog: deviceLog, logger: quiet,
    lanes: laneOptions,
    // a live governance statement — a vote, a proposal, a rules or policy update — verified at this device's rail
    govRail, onGovChange: govChanged,
    contactChannel, onContactReply: landTurn, onContactMessage: landMessage,
    // a join request — for the box, a contact joining the pair circle it founded: admit, promote to co-admin (the pair
    // roster's rule), return the box's proven per-circle address, hand the circle the newcomer's
    pendingRedeems: pendingPeerRedeems,
    onAdmitted: (a) => pairRoster?.onAdmitted?.(a),
    publishEvent: (e) => walkLog({ kind: 'redeem', ...(e?.type ? { type: e.type } : {}), circleId: e?.circleId ?? e?.groupId ?? null }),
    // the box keeps a circle's files over the fan's cap too (a poster's bucket sends those to the box alone), up to the
    // asked limit: it is the device that is on all along, so it gives them while the poster is away
    circleMedia: { blobs: boxCircleFiles, keepsOverCap: true },
    refusedAt: (subtype) => (why) => { inboundRefusal(subtype)(why); walkLog({ kind: 'inbound-refused', subtype, why }); },
    // a threaded answer to a post lands in that person's thread; on a function profile, whose door is open, the inbox's
    // own admission decides first, as for a message (the stranger budgets). Nothing of a refused answer is kept.
    deliverToContactThread: async ({ contactId, fromAddr, text, messageId, ts, replyTo }) => {
      // an answer from a per-circle address the box can tie to a person its inbox admitted lands in THAT person's thread
      const person = admittedCoMemberOf ? await admittedCoMemberOf(fromAddr) : null;
      if (person) return landTurn({ fromAddr: person.id, text, messageId, ts, replyTo });
      return admitThenLand({ contactId, fromAddr, text, messageId }, () => landTurn({ contactId, fromAddr: contactParts(contactId ?? fromAddr).webid, text, messageId, ts, replyTo }));
    },
    peerFiles: false,
  });
  const router = makePeerRouter({
    handlers: {
      ...inbound,
      // A screen a person asked to connect (`/scherm`) sends its offer; the door, once up, grants it.
      [SCREEN_OFFER_SUBTYPE]: blockedFirst((a) => agent?.messageRequests?.isBlocked?.(a), (from, payload) => screenOffer.handle?.(from, payload)),
      // a screen waiting for its grant says it is there: nothing to do — its message alone releases what was held for it
      [SCREEN_WAITING_SUBTYPE]: blockedFirst((a) => agent?.messageRequests?.isBlocked?.(a), () => {}),
      // a companion's owner granted this bot ops there: the companion sends the tokens; kept only from a companion contact
      [COMPANION_GRANT_SUBTYPE]: blockedFirst((a) => agent?.messageRequests?.isBlocked?.(a), (from, payload) => companionGrantDoor.accept?.(from, payload)),
      // a linked person revoked one of their devices: the root's tombstone, which any party may deliver
      [IDENTITY_LINK_REVOKE_SUBTYPE]: blockedFirst((a) => agent?.messageRequests?.isBlocked?.(a), (from, payload) => linkRevokeDoor.handle?.(payload)),
    },
    // TESTING ONLY (`ONDERLING_WALK_SHAPES=1`, an environment variable, off in every release config): the frame's key
    // NAMES, so an unrouted frame can be identified — never a value, an address, a key or a length
    defaultHandler: (from, payload) => walkLog({ kind: 'unrouted', from: String(from).slice(0, 12), subtype: payload?.subtype ?? null, type: payload?.type ?? null,
      ...(process.env.ONDERLING_WALK_SHAPES === '1' ? { keys: frameKeyNames(payload) } : {}) }),
    logger: quiet,
  });

  // the relay operator's tester code, through the same op a person's shell uses; the vault keeps it for the next boot
  const relayCode = (process.env.ONDERLING_RELAY_CODE ?? '').trim();
  if (relayCode) await callSkill('basis', 'set-relay-code', { url: relayUrl, code: relayCode }).catch(() => null);
  await agent.connectPeerTransport({ relayUrl, onPeerMessage: (env) => router(env) });

  // ── Presence in every circle: the per-circle addresses on the relay, then the announce ─────────
  // The same three acts both shells perform on connect (`registerCirclePresence`): prime the signing
  // identities and the sender authorization, register each per-circle address on the relay (signed —
  // an address IS a key), and only then announce. Without this the box was reachable at its profile
  // address alone: a circle's fan to its per-circle address went to a relay that had never heard of
  // it, and "a full member of your circles" was true of the lanes and false of the wire.
  const registerPresenceRound = async (extraCircleIds) => {
    let mine = null;
    try { mine = await callSkill('pinboard', 'listMyCircles', {}); } catch { mine = null; }
    // …minus a circle the fold says was left or removed (the one shared filter every shell asks)
    const circleIds = presenceCircleIds(mine, mine?.circles, extraCircleIds);
    if (circleIds.length === 0) return null;
    await primeCircleSecurity({ agent, circleIds }).catch((err) => console.warn('device-runner: circle security priming failed:', err?.message ?? err));
    if (!agent.relay?.supportsAliases) return null;
    const circlesForPoint = () => circleIds;   // one relay here: every circle rides it
    circlesForPoint.pointsFor = () => [relayUrl];
    const stands = await registerCircleAddressesOnRelays({
      relays: agent.relays?.list?.() ?? [],
      circleIds,
      circleAddressFor: (cid) => agent.circleAddressFor?.(cid) ?? null,
      circleAddressSignerFor: (cid) => agent.circleAddressSignerFor?.(cid) ?? null,
      alsoAddresses: agent.ownAddressBindings?.() ?? [],   // the person address beside the per-circle ones
      // each self on its own sockets: a persona's circle registers on the persona's, beside its own person address
      relaysOf: (cid) => agent.relaysFor?.(cid) ?? null,
      alsoAddressesOf: (cid) => agent.ownAddressBindingsFor?.(cid) ?? [],
      // …and where each circle moved from at the last re-key, on the same relays (a member away through it writes there)
      formerAddressesFor: (cid) => agent.formerCircleAddressesFor?.(cid) ?? [],
      circlesForPoint,
      defaultRelayUrl: relayUrl,
      onError: (err, cid) => console.warn(`device-runner: circle-address register failed (${String(cid).slice(0, 12)}…):`, err?.message ?? err),
    }).then(() => true, (err) => { console.warn('device-runner: circle-address registration failed:', err?.message ?? err); return false; });
    return stands ? circleIds : null;
  };
  const announcePresence = async (circleIds) => {
    try { await announceCircleAddresses({ agent, circleIds }); }
    catch (err) { console.warn('device-runner: circle-address announce failed:', err?.message ?? err); }
    // …and the rosters as this device holds them now — who is in each circle and at which addresses.
    // A box that fans to nobody, or to an address nobody holds, is read from this line.
    const rosters = {};
    for (const cid of circleIds) {
      try {
        const r = await callSkill('pinboard', 'listGroupMembers', { groupId: cid });
        rosters[cid] = (r?.members ?? []).map((m) => ({ who: String(m.webid ?? '').slice(0, 8), set: (m.circleAddresses ?? []).map((a) => String(a).slice(0, 8)) }));
      } catch { rosters[cid] = null; }
    }
    walkLog({ kind: 'presence', circles: circleIds.length, rosters });
  };
  const registerCirclePresence = createPresenceRounds({ register: registerPresenceRound, announce: announcePresence });
  await registerCirclePresence();
  // a re-key moved this person's circle addresses: register the new ones (the ceremony waits for it)
  agent.onCircleRootMoved?.(({ circleIds }) => registerCirclePresence(circleIds));

  // The stashed offer (from `--enrol`, or a re-try from an earlier start): consumed exactly as both
  // shells consume a scanned one — registry record, presence, the roster seed from the sibling, the
  // announce, every lane's catch-up. No-op when nothing is stashed.
  const enrolDeps = {
    agent, callSkill,
    sendPeerMessage: (to, payload, o) => agent.sendPeerMessage(to, payload, o),
    storage: offerStash,
    registerCirclePresence: (ids) => registerCirclePresence(ids),
    // the point an offer names for a circle, taken up the one way (connectionPoints.js). The box keeps no points list and
    // has no set-relay of its own (its relay is its start argument), so a point is added beside its relay and the circle
    // addresses are registered on it again
    takeUpPoint: (url) => takeUpPoint(url, {
      primaryUrl: agent.relay?.url ?? null,
      addRelay: (u) => agent.addRelay(u, { awaitReady: true }),
      registerPresence: () => registerCirclePresence(),
    }),
    contentPulls: (circleId, siblingAddress) => Promise.allSettled([
      lanes.catchUps.task?.requestFrom(siblingAddress, circleId),
      lanes.catchUps.chat?.requestFrom(siblingAddress, circleId),
    ]),
  };
  // A circle another device of the person founded or joined (a kring joined on the phone): the same per-circle
  // step, run when the sibling's carry lands; the log says so. Asked for on connect with the other kicks below.
  agent.circleFollowSync?.setConsume((entry) => consumeCircleEntry(enrolDeps, entry));
  agent.circleFollowSync?.onLanded?.((r) => walkLog({ kind: 'circle-follow', from: String(r.from).slice(0, 12), circleId: r.circleId, ok: r.ok, steps: r.steps }));
  // a self's profile facts arrived from a sibling (its settings, name, policies): when, and whether the general self's
  agent.profileFactsSync?.onLanded?.((r) => walkLog({ kind: 'profile-facts-landed', general: r.general === true }));
  agent.bootstrapFromStashedOffer = () => consumeEnrollOffer(enrolDeps).then((r) => {
    if (r?.consumed) {
      walkLog({ kind: 'enroll-offer', cleared: r.cleared, circles: r.circles?.map((c) => ({ id: c.circleId, ok: c.ok, steps: c.steps })) });
      console.log(`device-runner: joined ${r.circles?.filter((c) => c.ok).length ?? 0} circle(s) from the offer${r.cleared ? '' : ' — some did not complete; retried on the next start'}.`);
    }
    return r;
  }).catch((err) => { console.warn('device-runner: the offer could not be consumed now — retried on the next start:', err?.message ?? err); });
  agent.bootstrapFromStashedOffer().then(async () => {
    // The operator's word at install that THIS box is the person's primary contact address — the tap, headless. Only
    // while nobody else holds it (claimAtStart): a person who moved it to another device in the app keeps that choice.
    const primaryWanted = /^(1|true|yes)$/i.test(String(process.env.ONDERLING_PRIMARY_DEVICE ?? '').trim());
    const primaryHeld = primaryWanted ? await agent.primaryDevice?.held?.().catch(() => null) : null;
    if (primaryWanted && !claimAtStart({ wanted: true, held: primaryHeld, myDeviceId: agent.myDeviceId?.() ?? null })) {
      console.log('device-runner: another of your devices is the primary contact address now; this box leaves it there.');
    } else if (primaryWanted) {
      try {
        const { makeThisDevicePrimary } = await import('../src/v2/circleAddressAnnounce.js');
        const r = await makeThisDevicePrimary({ agent, logger: console });
        walkLog({ kind: 'primary-device', circles: r.circles, announced: r.announced, claimed: r.device?.ok === true, personAddress: String(agent.personAddress?.() ?? '').slice(0, 12), profile: String(agent.pubKey ?? '').slice(0, 12) });
        console.log(`device-runner: this device is the primary contact address (${r.announced}/${r.circles} circle(s) told; the relays re-registered).`);
        if (r.device?.point?.ok === false) console.log('device-runner: it cannot sign the circle changes yet (no circle root): run a phrase ceremony on it once.');
      } catch (err) { console.warn('device-runner: could not claim the primary contact address:', err?.message ?? err); }
    }
  });

  // Which lanes this device actually carries. Said out loud because a missing rail is invisible: the
  // device would run, receive nothing on that lane, and look like a quiet network rather than a
  // half-composed agent.
  const live = Object.fromEntries(Object.entries(lanes.catchUps).map(([k, v]) => [k, !!v]));
  walkLog({ kind: 'lanes', ...live });
  // A repeat of a message this device already took, not handed on (the durable inbound record). The subtype only,
  // never who. Kept in the walk log while the record is new: a frame wrongly recorded as taken shows up here.
  agent.sa?.agent?.on?.('inbound-repeat', ({ subtype }) => walkLog({ kind: 'inbound-repeat', subtype }));
  const dark = Object.entries(live).filter(([, on]) => !on).map(([k]) => k);
  if (dark.length) console.warn(`device-runner: no rail for ${dark.join(', ')} — this device will not converge on ${dark.length === 1 ? 'that lane' : 'those lanes'}`);

  // Changes this box handed the main device and has not seen signed: the panel line the shells paint, said at startup
  // (the box has no screen). Counts only.
  callSkill('household', 'ownSpineOutbox', {}).then((s) => {
    if (!s?.ok) return;
    walkLog({ kind: 'own-spine-outbox', waiting: s.waiting, overDay: s.overDay, unsent: s.unsent, maybeLost: s.maybeLost });
    if (s.maybeLost > 0) console.warn(`device-runner: ${s.maybeLost} change(s) may not have come through — sent to the previous main device and never confirmed; check them.`);
    else if (s.unsent > 0) console.warn(`device-runner: ${s.unsent} change(s) were not sent — the main device was unreachable for too long; make them again.`);
    else if (s.overDay > 0) console.log(`device-runner: ${s.overDay} change(s) have waited over a day for the main device.`);
  }).catch(() => {});

  // THE START QUEUE (shared, startQueue.js): what arrived while this device was down, every lane's catch-up and every
  // own-device ask, in one order and one step at a time (web and the phone run the same queue; the box has no screen,
  // so no circle goes first). Each step is logged as it starts, and the run once with how many circles it covered.
  const LANE_LOG = { membership: 'membership', gov: 'governance', key: 'keys', task: 'tasks', chat: 'chat' };
  setTimeout(() => {
    runStartQueue({
      catchUps: lanes.catchUps,
      siblings: startQueueSiblings(agent),
      callSkill,
      onStep: (st) => walkLog({ kind: 'catch-up-kick', lane: st?.sibling ?? LANE_LOG[st?.lane] ?? st?.lane, ...(st?.circleId ? { circle: String(st.circleId).slice(0, 12) } : {}) }),
    }).then((r) => walkLog({ kind: 'start-queue', circles: r.circles, steps: r.steps, failed: r.failed })).catch(() => {});
  }, 2000);
  // The circles the person's other devices are in that this box is not (founded or joined while it was down).
  setTimeout(() => {
    agent.circleFollowSync?.requestFromSiblings?.().catch(() => { /* the carry brings a later one either way */ });
    walkLog({ kind: 'catch-up-kick', lane: 'circle-follow' });
  }, 2700);
}

// ── Telegram, only if a token is here ───────────────────────────────────────────────────────────
// From the environment only: a file in the home folder once handed a developer's local run the LIVE bot's token.
const tgToken = String(process.env.TG_BOT_TOKEN ?? '').trim() || null;
// ── Whose node this is: a bot's install names its profile a function's, once (refused on a person's profile) ────
if (String(process.env.ONDERLING_PROFILE_KIND ?? '').trim() === 'function') {
  try { await agent.markFunctionProfile(); } catch (err) { console.warn(`device-runner: ${err?.message ?? err}`); }
}
// The bot's inbox door follows the profile: a person's node never answers its inbox.
if (contactChannel) {
  inboxDoor = await createInboxDoor({
    profileKind: () => agent.profileKind(), sendTurn: (turn) => contactChannel.sendTurn(turn),
    // a turn from a person whose Basis identity is linked to a row here: the root its device statement chains to
    linkedRootOf: (turn) => linkedTurn.verify?.(turn) ?? null,
  });
}

// ── The host's one clock: every timed thing this box does is a job on it, started in the order added ──────────
const hostTick = createHostTick({ onError: (e) => walkLog({ kind: 'tick-error', job: e.job, error: e.error }) });

// ── The assistant: its doors (Telegram, the bot's inbox), ONE engine behind them ─────────────────────────────
let tgRunner = null;
// the door bridge (Telegram + the in-app inbox), set when the runner is built: a tool call asks it whether its chat shows pictures
let doorBridge = null;
if (tgToken || inboxDoor.bridge) {
  const { TelegramBridge } = tgToken ? await import('@onderling/chat-agent/bridges/telegram') : {};
  // Who gets in without a code: the admin named at start and a configured allow-list (the bootstrap). Everyone else
  // needs a code the admin hands out (`/cohort`, `/invite`). There is no open door any more.
  const adminUid = String(process.env.TG_ADMIN_UID ?? '').trim() || null;
  const bootstrapUids = [adminUid, ...String(process.env.TG_ALLOWED_CHAT_IDS ?? '').split(',')]
    .map((s) => String(s ?? '').trim()).filter((s) => s && s !== '*');

  // Scope, then interpret: the apps this bot acts in are the owner's setting, read at boot, and the catalogue
  // every surface of the door projects — the model's tools included — holds only theirs.
  // The admin switches apps from the door (`/apps on tasks`): the parameter is written and the catalogue recomposed.
  const isFunctionProfile = (await agent.profileKind?.()) === 'function';
  const doorCatalogue = createDoorCatalogue({
    householdManifest: agent.manifest,
    // A household bot composes exactly its map (`botOpMap.js`); a person's box its app list, as before.
    slim: isFunctionProfile,
    // a household bot composes its template's plugins, fixed (no app switch); a person's box its app list
    getApps: () => (isFunctionProfile ? householdBotApps() : agent.getParamValue?.(ASSISTANT_APPS_PARAM_KEY)),
    ...(isFunctionProfile ? {} : { setApps: (list) => callSkill('params', 'set-param', { key: ASSISTANT_APPS_PARAM_KEY, value: list }) }),
  });
  const apps = doorCatalogue.apps();
  // The model is the optional half of this optional half: a key without its SDK is a warning and a
  // Telegram that answers without a model, never a device that is not there.
  // filled once the bot's thread rows exist (below); a call before that is counted in the walk log only
  const usageCounts = { add: null };
  const built = await buildAssistantLlm({
    model: process.env.PRIVATEMODE_MODEL,
    // One retry on the fallback model after a timeout — said in the walk log, so a slow route is visible.
    // Stamped, so a week's fallbacks can be counted and set beside the turns (their op and ms) to confirm the timeout.
    onFallback: (e) => walkLog({ kind: 'llm-fallback', at: new Date().toISOString(), ...e }),
    // a provider error reaches the model watch (an account over its limit is told to the admin)
    onProviderError: (err) => modelWatch.ref?.providerError(err),
    // the prompt cache (a cache per person), and every call's counts in the walk log: how much of the prompt came
    // from the cache is what the monthly token limit is measured against — counts only, never words
    cacheSalt: promptCacheSecret(),
    meter: (u) => {
      walkLog({ kind: 'llm-usage', model: u.model ?? null, prompt: u.promptTokens, cached: u.cachedPromptTokens ?? 0, completion: u.completionTokens, ...(u.estimated ? { estimated: true } : {}) });
      // the month's counts: the person's own on their row (`/verbruik`), every call in the household's total (`/status`)
      usageCounts.add?.(u.subject ?? null, u);
    },
  });
  const llm = built?.llm ?? null; const llmModel = built?.model ?? null; const llmRoute = built?.route ?? null;
  // The flag wins; the box's .env can set it without touching the container's command (a fixture-collecting week).
  // A long-poll that stopped or stalled (a sleep, a network change, an error Telegraf does not retry) leaves the bot
  // running and deaf: the box says so and exits, and the container's restart policy starts it fresh.
  const tgBridge = tgToken ? new TelegramBridge({
    botToken: tgToken, mode: 'long-polling',
    apiRoot: String(process.env.ONDERLING_TELEGRAM_API_ROOT ?? '').trim() || undefined,
    // the error as codes only (its message can carry the bot URL, and so the token), in the console and the log alike
    onPollingDown: ({ reason, codes }) => {
      console.error(`device-runner: Telegram's long-poll ${reason}${codes ? ` (${JSON.stringify(codes)})` : ''} — exiting so the box restarts it`);
      try { walkLog({ kind: 'telegram-down', reason, ...(codes ? { error: codes } : {}) }); } catch { /* the exit below is what matters */ }
      setTimeout(() => process.exit(1), 500).unref?.();
    },
  }) : null;
  // the household's reminder settings as the admin set them (the welcome says them; the tick obeys them)
  // what each role may do on this bot (`/huishouden roles standard|flat`): the menus, the screens and the model read it
  const rolesPreset = () => rolesPresetFrom(agent.getParamValue?.(ROLES_KEY));
  const reminderSettings = () => ({ reminders: remindersModeFrom(agent.getParamValue?.(REMINDERS_KEY)), quiet: quietHoursFrom(agent.getParamValue?.(QUIET_KEY)), rules: reminderRulesFrom(agent.getParamValue?.(REMINDER_RULES_KEY)), lead: leadOf(reminderRulesFrom(agent.getParamValue?.(REMINDER_RULES_KEY))), inApp: inAppModeFrom(agent.getParamValue?.(HOUSEHOLD_IN_APP_KEY)) });
  const turnLogMode = values['walk-log-turns'] ?? (process.env.ONDERLING_WALK_LOG_TURNS || undefined);
  // Every person is a contact with a role, and their calls carry them to the host gate.
  // Telegram's menu lists, made once the door runs; a publish that fails is logged, never fatal (the commands still work typed)
  const commandMenus = {
    ref: null,
    publish() { this.ref?.publish().then(() => walkLog({ kind: 'command-menu', ok: true }), (e) => walkLog({ kind: 'command-menu', ok: false, reason: String(e?.message ?? e).slice(0, 120) })); },
  };
  const botUsers = createBotUsers({ store: contactBookStore(callSkill), adminUid, onChange: () => commandMenus.publish() });
  // Admission by code: the signing secret in the bot's sealed vault, the cohort and spent codes in a sealed store.
  const admission = createBotAdmission({
    secretVault: chatVault,
    store: dataSourceRowStore(await stores.botAdmissionSource(), 'mem://basis/bot-admission/'),
  });
  // The door's admission, once: who is let in, their tier in the gate, and the role their thread's tools follow.
  const doorAdmit = createDoorAdmit({
    users: botUsers, admission, bootstrapUids, setDoorCaller: agent.setDoorCaller, clearDoorCaller: agent.clearDoorCaller,
    // admitted at the inbox door WITH a device statement: the person's app hears it (the identity link, made below;
    // read at the time of the admission, never before the box is up)
    onAdmittedWith: (row, who) => identityLink?.admittedWith(row, who),
  });
  // Everyone in the book is in the gate from the start: the reminder tick and the Sunday overview act AS a person, and
  // after a restart nobody has written yet. A book the gate cannot take is said, not fatal (the door still tiers on the
  // next message).
  // the inbox's own admission, decided before a turn is kept — a function profile's inbox only (a person's book is theirs)
  if (botInstall) {
    inboundAdmit = createInboundAdmission({
      admit: doorAdmit,
      isKnown: (key) => agent.isKnownPeer?.(key) ?? false,
      // someone the door already admitted (a code, a bootstrap id, a linked root) is a household member, never a stranger
      held: async (contactId, { linkedRoot } = {}) => bootstrapUids.includes(contactId)
        || Boolean(await botUsers.find?.('web', contactId, linkedRoot ? { linkedRoot } : {})),
      count: (e) => walkLog(e),   // kind + reason, never who
    });
    admittedCoMemberOf = makeAdmittedCoMember({
      myCircleIds: async () => ((await callSkill('pinboard', 'listMyCircles', {}))?.circles ?? []).map((c) => (typeof c === 'string' ? c : (c?.groupId ?? c?.id))),
      rosterOf: async (circleId) => (await callSkill('pinboard', 'listGroupMembers', { groupId: circleId }))?.members ?? [],
      // the inbox door's people (a Telegram person has no contact thread here to land in)
      admittedRows: async () => (await botUsers.list()).filter((u) => u.channel === 'web'),
    });
  }
  const inGate = await doorAdmit.atStart().catch((e) => { console.warn(`device-runner: could not put the bot's people in the gate at start: ${e?.message ?? e}`); return null; });
  walkLog({ kind: 'gate-at-start', people: inGate });
  // A bot nobody can get into: no admin yet and no bootstrap id. One code for one person, printed HERE (the box's
  // console, never a chat or the walk log) — the first person admitted is the bot's admin.
  let bootstrapCode = null;
  if (!bootstrapUids.length && !(await botUsers.list()).some((u) => u.role === 'admin')) {
    await admission.openCohort({ ceiling: 1, days: 1 });
    bootstrapCode = await admission.code();
    console.log(`device-runner: this bot has no admin yet — send it, within a day:  /start ${bootstrapCode}`);
    // A code the door hands out on a node that is NOT a household bot admits people into a person's assistant: no bot map,
    // no roles' columns, no reminders. Said where the operator reads the code (seen on the tablet, 2026-10-02: the
    // profile kind was left empty in the box's .env).
    if (!isFunctionProfile) {
      console.warn('device-runner: ⚠ this node is not a household bot (ONDERLING_PROFILE_KIND is not "function") — the code admits people into a PERSON\'s assistant. Set ONDERLING_PROFILE_KIND=function in the box\'s .env for a household bot.');
      walkLog({ kind: 'not-a-household-bot', admission: 'codes' });
    }
  }
  // Each person's thread: its turns on the (sealed) device log, its settings in a sealed store — kept across restarts.
  const threads = createBotThreads({
    eventLog: deviceLog,
    store: await threadRows.promise,
    memoryDefault: () => agent.getParamValue?.(ASSISTANT_MEMORY_DEFAULT_KEY),
  });
  threadRows.reload = () => threads.load();
  usageCounts.add = (subject, u) => threads.addUsage(subject, u);
  await threads.load();
  // The door's call: the assistant's own ops answered here (each after the host gate), the rest on to the agent — the
  // same call a typed line and a scheduled overview take.
  // The household's export (the one format kept readable across versions): one a night into the bot's data dir, the
  // last few kept, so the box's snapshot carries it off; the admin reads one back with /import.
  const exportsDir = path.join(dataDir, 'exports');
  // An unlocked export key does not outlive its hour (an admin who unlocked and then said No, or never imported):
  // removed when it is read past its time, and swept every minute.
  const sweepUnlocked = () => {
    const p = path.join(dataDir, UNLOCKED_KEY_FILE);
    try { if (!unlockedSecret(readFileSync(p, 'utf8'))) rmSync(p, { force: true }); } catch { /* none */ }
  };
  sweepUnlocked();
  hostTick.add('unlocked-key-sweep', { every: 60_000, run: sweepUnlocked });
  const exportFiles = exportDirFiles(exportsDir);
  const exportShelf = createExportShelf({
    files: exportFiles,
    exportNow: async () => {
      // beside it, the bot's own recovery file (its circles and their members, sealed to its recovery phrase — the
      // existing carrier): one snapshot of the folder then holds all a restore needs besides the phrase
      try {
        const rec = await callSkill('household', 'exportRecoveryFile', {});
        if (rec?.ok && typeof rec.file === 'string') { mkdirSync(exportsDir, { recursive: true, mode: 0o700 }); writeFileSync(path.join(exportsDir, 'recovery-file.txt'), rec.file, { mode: 0o600 }); }
      } catch { /* the export goes on without it */ }
      return exportFromHost({
        items: () => agent.householdItems(),
        people: () => botUsers.list(),
        params: async () => (await callSkill('params', 'list-user-params', {}).catch(() => null))?.params ?? [],
        // the switches kept as planned rows (a person's week overview, an announcement off) travel as switches
        planned: async () => { await planned.load(); return planned.rows(); },
      });
    },
    // sealed to the admin's export key once one is set (`bin/export-key.mjs set`, on the box)
    // no key set → plain; a key that cannot be read (permissions, a cut-off file) → the write FAILS, never goes out plain
    sealWith: async () => {
      let text;
      try { text = readFileSync(path.join(dataDir, EXPORT_KEY_FILE), 'utf8'); } catch (e) { if (e?.code === 'ENOENT') return null; throw e; }
      return JSON.parse(text);
    },
    onWritten: (e) => walkLog({ kind: 'export', ok: e.ok, sealed: Boolean(e.sealed), ...(e.name ? { name: e.name } : {}), ...(e.error ? { error: e.error } : {}) }),
  });
  // A household bot's people connect screens (`/scherm`): the grant is their role column, each token acting as them.
  const reach = createPersonReach({ bridges: { telegram: tgBridge, web: inboxDoor.bridge }, users: botUsers, threads });
  /** A line in the admin's private chat (no admin yet: nobody to tell). */
  const tellAdmin = async (text) => {
    const admin = (await botUsers.list()).find((u) => u.role === 'admin');
    if (admin) await reach.sendToPerson(admin.id, { text });
  };
  // A person's agenda as a link (`/agenda-link`): the household's companion serves each person's sealed file, through
  // the relay. WHICH companion and where its links are served comes from the contact the bot holds (its card), read
  // each time — no companion among its contacts, no link; off in the household until the admin switches it on.
  // What it may do THERE is the grant the companion's owner gave it from their app: one token per op, delivered over the
  // relay, kept per companion (`companionGrant.js`, sealed on disk) and presented on every call — the companion's gate
  // checks it, revocation first. The key it calls with is the tokens' subject.
  const companionGrants = isFunctionProfile ? createCompanionGrants({
    vault: new VaultNodeFs(path.join(dataDir, 'companion-grants.json'), vaultPassphrase()),
    self: () => agent.identity?.chat?.pubKey ?? null,
    callSkill,
  }) : null;
  if (companionGrants) {
    companionGrantDoor.accept = async (from, payload) => {
      const r = await companionGrants.accept(from, payload).catch(() => ({ ok: false, reason: 'error' }));
      walkLog({ kind: 'companion-grant', from: String(from).slice(0, 12), ok: r.ok, ...(r.ok ? { ops: r.ops } : { reason: r.reason }) });
    };
  }
  const companionCall = async (node, skill, data) => {
    const token = await companionGrants?.tokenFor(node, skill).catch(() => null) ?? null;
    try {
      return Parts.data(await agent.sa.peer.invoke(node, skill, [DataPart(data)], token ? { token } : {})) ?? null;
    } catch (err) {
      walkLog({ kind: 'companion-call', op: skill, ok: false, presented: !!token, error: String(err?.message ?? err).slice(0, 120) });
      // the companion's gate refused the grant it presented (its owner revoked it): drop it, and tell the admin — once
      const r = companionGrants ? await companionGrants.refused(node, token, err).catch(() => null) : null;
      if (r?.dropped) walkLog({ kind: 'companion-grant-ended', from: String(node).slice(0, 12) });
      if (r?.tell) await tellAdmin(t('circle.bot.agenda_grant_ended')).catch(() => {});
      throw err;
    }
  };
  const feeds = isFunctionProfile ? createBotFeeds({
    threads,
    events: async () => (await agent.reminderSources())?.events ?? [],
    people: () => botUsers.list(),
    calendarName: async () => t('circle.bot.agenda_calendar_name'),
    companion: () => loadFeedCompanion({ callSkill }),
    put: (node, id, envelope) => companionCall(node, 'feed.put', { id, envelope }),
    drop: (node, id) => companionCall(node, 'feed.drop', { id }),
  }) : null;
  // The host's planned work (the own-devices store): its own rows and those of the people it is the device for — the
  // Sunday overview of each person who asked for it. Sealed on disk; reaches no circle.
  const boxTz = process.env.TZ || Intl.DateTimeFormat().resolvedOptions().timeZone;
  // ...and the rows in the stores of the circles it holds (a circle row runs only by the runner's rule, below)
  // a row it writes into a circle's store (the household's announce rows) is signed with its circle key
  const planned = createIntentionBook({
    store: await agent.ownStore(), circles: () => agent.heldCircleStores(), actor: 'host',
    signerFor: async (circleId) => ({ identity: await agent.circleIdentityFor(circleId), ref: agent.identity?.chat?.pubKey }),
  });
  await planned.load();
  // What a change tells the others it concerns (a new, moved or cancelled appointment; a chore given): at once, after
  // the op, through the door — held through a person's quiet hours and said in their next message.
  const announcer = isFunctionProfile ? createAnnouncer({
    users: botUsers, threads, reach, t, tz: boxTz,
    quiet: () => reminderSettings().quiet, log: deviceLog,
    // the walk log keeps who (the last digits), which item (its tail), what kind and how it went — never its words
    onAnnounced: (e) => walkLog({ kind: 'announce', ts: new Date().toISOString(), to: String(e.personId).slice(-4), ...(e.item ? { item: String(e.item).slice(-6) } : {}), what: e.kind, outcome: e.outcome, ...(e.reason ? { reason: e.reason } : {}), ...(e.count ? { count: e.count } : {}) }),
  }) : null;
  const screens = isFunctionProfile ? createBotScreens({
    threads,
    isAdmitted: async (person) => (await botUsers.list()).some((u) => u.id === person),
    sendPrivately: (person, text, rememberAs, buttons) => reach.sendToPerson(person, { text, rememberAs, noPreview: true, ...(buttons ? { buttons } : {}) }),
    // Opened inside Telegram: the launch data Telegram signs under this bot's token says who opened the screen
    verifyLaunch: tgToken ? (initData) => verifyTelegramLaunch(initData, { botToken: tgToken }) : null,
    personOfTelegram: async (telegramId) => (await botUsers.find('telegram', telegramId))?.id ?? null,
    // the "Open het scherm" button, in a Telegram person's own chat (Telegram opens only an https page)
    launchButton: (person) => {
      const botAddress = agent.identity?.chat?.pubKey ?? null;
      if (!tgToken || !/^https:\/\//.test(appUrl) || !botAddress || !String(person).startsWith('telegram:')) return null;
      const webApp = encodeScreenLaunchLink(appUrl, { botAddress, relayUrl: relayUrl || null, botName: tgBridge?.botUsername ? `@${tgBridge.botUsername}` : null });
      return { label: t('circle.bot.screen_open', {}, threads.langOf(person) ?? undefined), webApp };
    },
    launchLabel: (person) => t('circle.bot.screen_label_telegram', {}, threads.langOf(person) ?? undefined),
    // the offer's question, in the person's own language, with the code their screen shows; Ja / Nee buttons send
    // `/koppelen`, which counts only from this private door
    ask: (person, { codes, replaced, label = null, toolbox = null, ops = null }) => {
      const lang = threads.langOf(person) ?? undefined;
      const tp = (k, p) => t(k, p, lang);
      // a toolbox's page says which toolbox it pairs for: '<label> wil koppelen voor toolbox <naam>' (L1049), and what it
      // may then do, one line per op in the household's own words: the question is as wide as the grant (L1113)
      const opLine = (id) => { const [app, op] = String(id).split('.'); return `• ${opDescription(app, op, lang)?.what ?? id}`; };
      const who = toolbox ? [
        tp('circle.bot.screen_confirm_toolbox', { label: label ?? 'scherm', toolbox }),
        // `tools.useTool` is said once in words ('use the toolbox X'), never as an op id; the rest one line each
        ...(Array.isArray(ops) && ops.length ? [
          tp('circle.bot.screen_confirm_toolbox_ops'),
          ...(ops.includes('tools.useTool') ? [tp('circle.bot.screen_confirm_toolbox_use', { toolbox })] : []),
          ...ops.filter((op) => op !== 'tools.useTool').map(opLine),
        ] : []),
      ] : [];
      const text = [...who, tp('circle.bot.screen_confirm_question'), ...(replaced ? [tp('circle.bot.screen_confirm_replaced')] : [])].join('\n');
      // the person PICKS the code their screen shows; "none of these" when it is not there (or they did not ask)
      return reach.sendToPerson(person, {
        text, rememberAs: tp('circle.bot.screen_confirm_remembered'),
        buttons: [...codes.map((c) => ({ id: `/koppelen ${c}`, label: c })), { id: '/koppelen geen', label: tp('circle.bot.screen_confirm_none') }],
      });
    },
    // a screen whose offer was not taken is told, so it says so instead of waiting
    tellRefused: (viewPubKey) => agent.sendPeerMessage(viewPubKey, { subtype: SCREEN_REFUSED_SUBTYPE }),
    expectRefusal: (viewPubKey) => agent.inviteExchange?.expectScreenRefusal?.(viewPubKey),
    columnOf: async (person) => screenColumnFor(doorCatalogue.catalogue(), (await botUsers.list()).find((u) => u.id === person)?.role ?? null, rolesPreset()),
    // a toolbox's page pairs only for a toolbox that is ON here (the toolboxes are made further down; asked at pairing time)
    toolboxOn: async (name) => ((await toolboxes?.listTools?.({}))?.toolboxes ?? []).some((b) => b.name === name),
    // its placed page (the address and the ops its operator named, L1113): the link `/scherm <toolbox>` sends, and the grant
    toolboxPage: async (name) => (await toolboxes?.pageOf?.(name)) ?? null,
    // a page this box serves itself: the entry its link carries, and a leaver's entries and cookies (made further down)
    pageEntry: async (person, name) => (await toolboxPages?.entryFor?.(person, name)) ?? null,
    dropPageEntries: async (person) => toolboxPages?.dropPerson?.(person),
    grant: async (g) => {
      const r = await agent.callSkill('household', 'grantSurface', { viewPubKey: g.viewPubKey, ops: g.ops, actingAs: g.actingAs, label: g.label, nonce: g.nonce, ...(g.toolbox ? { toolbox: g.toolbox } : {}) });
      // whether the grant reached the screen, or is held until it next speaks (the screen's address, its first characters)
      walkLog({ kind: 'screen-grant', screen: String(g.viewPubKey).slice(0, 8), ok: r?.ok !== false, delivery: r?.delivery ?? null });
      return r;
    },
    revokeView: async (viewPubKey) => {
      const revoked = (await agent.callSkill('household', 'revokeSurface', { viewPubKey }))?.revoked === true;
      walkLog({ kind: 'screen-revoke', screen: String(viewPubKey).slice(0, 8), revoked });
      return revoked;
    },
    listGrants: async () => (await agent.callSkill('household', 'listSurfaceGrants', {}))?.surfaces ?? [],
    notify: async (person, key, params) => {
      const lang = threads.langOf(person);
      await reach.sendToPerson(person, { text: t(key, { ...params, days: Math.round(SURFACE_GRANT_TTL_MS / 86_400_000) }, lang ?? undefined) });
    },
    where: () => ({ appUrl: appUrl || null, botAddress: agent.identity?.chat?.pubKey ?? null, relayUrl: relayUrl || null, botName: tgBridge?.botUsername ? `@${tgBridge.botUsername}` : null }),
  }) : null;
  // What admits, removes or re-roles people runs from a screen only after a yes in the person's private chat; the
  // screen hears the outcome (the answer itself — an invite link — is said in that chat).
  const stepUp = screens ? createStepUp({
    ask: (person, { text, buttons }) => reach.sendToPerson(person, { text, buttons, rememberAs: text }),
    tell: (viewPubKey, o) => agent.sendPeerMessage(viewPubKey, { subtype: STEP_UP_SUBTYPE, ...o }),
  }) : null;
  // A Telegram person links their Basis identity (`/koppel`): their app offers, their private chat confirms by the code.
  // Identity only: the row records their ROOT, and a turn from their app is theirs when a device statement chains to
  // it — not from a device the root revoked (its tombstone, kept here on disk). The bot's statement goes to the app.
  const linkTombstones = isFunctionProfile ? createLinkTombstones({ vault: new VaultNodeFs(path.join(dataDir, 'identity-link-tombstones.json'), vaultPassphrase()) }) : null;
  await linkTombstones?.load();
  const identityLink = isFunctionProfile ? createIdentityLink({
    users: botUsers, tombstones: linkTombstones,
    botAddress: () => agent.identity?.chat?.pubKey ?? null,
    ask: (person, { text, buttons }) => reach.sendToPerson(person, { text, buttons, rememberAs: text }),
    sendPrivately: (person, text) => reach.sendToPerson(person, { text, noPreview: true }),
    tellApp: (key, payload) => agent.sendPeerMessage(key, payload),
    expectAnswer: (key) => agent.inviteExchange?.expectLinkAnswer?.(key),
    listGrants: async () => (await agent.callSkill('household', 'listSurfaceGrants', {}))?.surfaces ?? [],
    revokeView: async (viewPubKey) => {
      const revoked = (await agent.callSkill('household', 'revokeSurface', { viewPubKey }))?.revoked === true;
      walkLog({ kind: 'screen-revoke', screen: String(viewPubKey).slice(0, 8), revoked });
      return revoked;
    },
    where: () => ({ appUrl: appUrl || null, botAddress: agent.identity?.chat?.pubKey ?? null, relayUrl: relayUrl || null, botName: tgBridge?.botUsername ? `@${tgBridge.botUsername}` : null }),
  }) : null;
  // The household in a linked person's own app (`/in-app`, behind the admin's `assistant.householdInApp`): an invite into
  // the household's own circle, bound to the chat key they linked; the bot founds the circle the first time someone is
  // invited, and is then present in it as a function (its kind on its own row), as after a join.
  const householdInApp = isFunctionProfile && agent.householdCircleId ? createHouseholdInApp({
    callSkill, circleId: agent.householdCircleId, selfWebid: agent.identity?.chat?.pubKey ?? agent.pubKey,
    name: () => t('circle.bot.household_circle_name'), relayUrl: () => relayUrl || null, relayCodeFor: (url) => agent.relayCodes?.codeFor(url) ?? null,
    identityOf: (addr) => agent.identityOfAddress?.(addr) ?? addr,
    // the invite as a link that opens the app (where it is served) with it
    appUrl: () => appUrl || null,
    onCreated: async ({ circleId }) => {
      await circleSeams.reachable?.(circleId);
      const handle = tgBridge?.botUsername ?? t('circle.bot.household_circle_name');
      const said = await agent.emitMemberProps?.({ circleIds: [circleId], props: { handle, kind: 'function' } }).catch(() => null);
      walkLog({ kind: 'household-circle', created: true, saidKind: (said?.emitted ?? []).length > 0 || (said?.unchanged ?? []).length > 0 });
    },
  }) : null;
  // The bot's door in each circle it joined: a member who names it is answered there, as that member with their role in
  // that circle, in that circle's lists — one runner per circle (its own lists' lines and memory), no door ops at all.
  const circleCatalogue = createDoorCatalogue({ householdManifest: agent.manifest, slim: true, getApps: () => householdBotApps(), withoutDoorOps: true });
  const botCircleRef = () => agent.identity?.chat?.pubKey ?? null;
  const doorCallRef = { fn: null };
  const circleDoors = isFunctionProfile && circleSeams.join ? createCircleDoors({
    roster: async (circleId) => (await callSkill('pinboard', 'listGroupMembers', { groupId: circleId }).catch(() => null))?.members ?? [],
    botRef: () => botCircleRef(),
    botHandle: (circleId) => botCirclesRef.ref?.handleIn(circleId) ?? null,
    setDoorCaller: (id, role) => agent.setDoorCaller(id, role),
    clearDoorCaller: (id) => agent.clearDoorCaller(id),
    // the bot's line onto the circle's chat: signed with its per-circle key and fanned, as any member's
    post: (circleId, text, said) => agent.chatEmit(circleId, { msgId: `bot-${randomBytes(9).toString('hex')}`, ts: Date.now(), text, actor: botCircleRef(), ...(said ? { said } : {}) }),
    makeRunner: ({ circleId, bridge, roleOf }) => composeCircleRunner({
      // through the door's call (composed below; a runner is built on a circle's first line): it refuses the assistant's
      // own ops for a circle's call, and hands the rest to the agent's door gate
      circleId, bridge, roleOf, agentCall: (a, o, x, ctx) => doorCallRef.fn(a, o, x, ctx), catalogue: circleCatalogue,
      t, lang: values.lang, ...(llm ? { llm, llmRoute, interpret: interpretToCommand } : {}), expand: expandAdds({ t }),
    }),
    // what happened, never what was said
    log: walkLog,
  }) : null;
  const botCirclesRef = { ref: null };
  // The circles a household bot joins on its admin's word (`/kring`), and lets go of: what it left or was removed from is
  // forgotten on this box. Its roster handle names the bot and its operator, so the circle knows whose bot it admits.
  const botCircles = isFunctionProfile && circleSeams.join ? createBotCircles({
    store: dataSourceRowStore(await stores.botCirclesSource(), 'mem://basis/bot-circles/'),
    join: circleSeams.join,
    leave: circleSeams.leave,
    forget: async (circleId) => {
      await circleDoors?.forget(circleId);
      const r = await agent.forgetCircleContent(circleId);
      walkLog({ kind: 'circle-forgotten', circleId: String(circleId).slice(0, 12), ok: r?.ok === true, rows: r?.rows ?? 0, entries: r?.entries ?? 0 });
      return r;
    },
    ask: (person, { text, buttons }) => reach.sendToPerson(person, { text, buttons, rememberAs: text }),
    handle: async () => botCircleHandle(tgBridge?.botUsername ?? null, (await botUsers.list()).find((u) => u.role === 'admin')?.displayName ?? null),
  }) : null;
  botCirclesRef.ref = botCircles;
  // a circle line the box passes over before the door says why — once per reason and circle, like the door's own
  const linePassedSaid = new Set();
  const noteLinePassed = (reason, circleId) => {
    const key = `${reason}|${circleId}`;
    if (linePassedSaid.has(key) || linePassedSaid.size > 500) return;
    linePassedSaid.add(key);
    walkLog({ kind: 'circle-line-passed', reason, circleId: String(circleId).slice(0, 12) });
    console.info(`device-runner: a circle line in ${String(circleId).slice(0, 12)}… was passed over (${reason}); further ones are not said`);
  };
  if (botCircles && circleDoors) {
    // a member gone from a circle's roster leaves the host gate (the circle door tiered them)
    circleSeams.rosterChanged = (circleId) => circleDoors.rosterChanged(circleId).catch(() => {});
    // a circle message landed: read from the log (the rail verified its author), fed when it is a joined circle's
    circleSeams.landed = async ({ msgId, circleId }) => {
      try {
        if (!(await botCircles.isJoined(circleId))) { noteLinePassed('not-joined', circleId); return; }
        const e = deviceLog.query({}).find((x) => x?.id === msgId && x?.type === 'chat-message');
        if (!e) { noteLinePassed('not-in-log', circleId); return; }
        await circleDoors.landed({ circleId, msgId, authorRef: e.actor, text: e.payload?.text, ts: e.ts });
      } catch (err) { console.warn(`device-runner: a circle line was not handled: ${err?.message ?? err}`); }
    };
  }
  if (botCircles) {
    circleSeams.removed = async (circleId) => {
      try {
        if (!(await botCircles.isJoined(circleId))) { walkLog({ kind: 'circle-removal-skipped', circleId: String(circleId).slice(0, 12), reason: 'not-joined' }); return; }
        const why = {};
        if (await circleSeams.stillIn(circleId, why)) { walkLog({ kind: 'circle-removal-skipped', circleId: String(circleId).slice(0, 12), reason: why.reason ?? null }); return; }
        const r = await botCircles.removed(circleId);
        walkLog({ kind: 'circle-removed', circleId: String(circleId).slice(0, 12), ok: r.ok });
      } catch (err) { console.warn(`device-runner: a removal from a circle was not handled: ${err?.message ?? err}`); }
    };
  }
  // A CIRCLE'S TOOLBOXES (L1035). The operator PLACES a toolbox as one file, <data-dir>/toolboxes/<name>.json
  // ({name, url, words: [{word, tool, field, says?, slots?}]}; `slots`: phrases that fill a tool parameter, read in
  // toolboxes.js), beside its key, <data-dir>/toolboxes/<name>.key (or the env value
  // TOOLBOX_KEY_<NAME>): no chat line carries an address, a tool id or a key, and the key never appears in a reply, a
  // refusal, a log line or the list of tools. A placed toolbox is off until the admin's yes (`/toolbox <naam> aan`);
  // which are on lives in this box's vault. Mounted on the waist like any app.
  const toolboxDir = path.join(dataDir, 'toolboxes');
  const toolboxes = makeToolboxOps({
    store: new VaultNodeFs(path.join(dataDir, 'toolboxes.json'), vaultPassphrase()),
    // a toolbox's page is never placed on the web app's own origin (refused at the switch)
    appUrl: appUrl || null,
    placedOf: async () => {
      let files = [];
      try { files = readdirSync(toolboxDir).filter((f) => f.endsWith('.json')); } catch { return []; }
      return files.map((f) => { try { return JSON.parse(readFileSync(path.join(toolboxDir, f), 'utf8')); } catch { return null; } }).filter(Boolean);
    },
    keyOf: async (name) => {
      const fromEnv = process.env[`TOOLBOX_KEY_${String(name).toUpperCase().replace(/[^A-Z0-9]/g, '_')}`];
      if (typeof fromEnv === 'string' && fromEnv.trim()) return fromEnv.trim();
      try { return readFileSync(path.join(toolboxDir, `${String(name).replace(/[^a-z0-9-]/g, '')}.key`), 'utf8').trim() || null; } catch { return null; }
    },
    log: (tag, what, fields) => walkLog({ kind: 'toolbox', what, ...fields }),
    // the words this door already uses (its commands, its manifests' gate words, its own gate's examples): not a toolbox's
    takenWords: () => doorTakenWords({
      // …and `help`, which the Telegram runner answers itself before the catalogue (src/telegram/runner.js: the slash `help`)
      commands: ['/help', ...['admin', 'member', 'observer'].flatMap((role) => (scopeCatalogueToRole(doorCatalogue.catalogue(), role, rolesPreset()).commandMenu ?? []).map((e) => e.command))],
      manifests: Object.values(doorCatalogue.manifestsByOrigin()),
    }),
  });
  await toolboxes.load();
  toolboxesRef = toolboxes;
  // A TOOLBOX'S PAGE served from this box: its files placed in <data-dir>/toolboxes/<name>/page/, served on localhost
  // only (the https server in front is the operator's), while that toolbox is on, to a browser that came in with the
  // entry of the link `/scherm <toolbox>` sends, or holds the cookie it was spent into. Entries and cookies live in a
  // sealed store of this box. ONDERLING_TOOLBOX_PAGE_PORT moves the port (0: any free one, said below).
  const pagePortEnv = Number.parseInt(process.env.ONDERLING_TOOLBOX_PAGE_PORT ?? '', 10);
  const toolboxPages = createToolboxPages({
    entries: createPageEntries({ store: new VaultNodeFs(path.join(dataDir, 'toolbox-pages.json'), vaultPassphrase()) }),
    pagesDir: toolboxDir,
    onToolboxes: async () => (screens ? ((await toolboxes.listTools({}))?.toolboxes ?? []).map((b) => b.name) : []),
    pageOf: (name) => toolboxes.pageOf(name),
    mayEnter: async (person, name) => Boolean(await screens?.mayUseToolbox?.(person, name)),
    t, port: Number.isInteger(pagePortEnv) && pagePortEnv >= 0 ? pagePortEnv : TOOLBOX_PAGE_PORT,
    log: (e) => {
      walkLog({ kind: 'toolbox-page', ...e });
      if (e.what === 'listening') console.log(`device-runner: toolbox pages on 127.0.0.1:${e.port}`);
      if (e.what === 'not-listening') console.warn(`device-runner: toolbox pages not served (${e.reason})`);
    },
  });
  await toolboxPages.sync();
  // the last list of things shown per thread, so a button carries only its number (L1035)
  const toolChoices = makeChoiceKeeper();
  // through the box's own gated call, as the person who tapped (`ctx`); the shopping list is the template's role
  const pickThing = makePickThing({ keeper: toolChoices, callSkill, shoppingList: () => templateLists(t).find((l) => l.kind === 'shopping')?.name ?? null });
  agent.mountAppOps('tools', {
    // a refusal or an empty answer told in the person's own language (`ctx.lang`): the sentence, never the key or an address
    useTool: async (args, ctx) => {
      // pictures only for a door that shows them (Telegram) or a screen that asks; the in-app thread paints words, so
      // nothing is fetched for it. A screen (a toolbox's own page) calls only ITS toolbox, the one its grant names (L1049)
      const notYours = screenToolboxRefusal(ctx, args);
      if (notYours) return { ...notYours, error: { code: notYours.code, message: t('circle.bot.toolbox_not_yours', { toolbox: String(args?.toolbox ?? '') }, ctx?.lang ?? undefined) } };
      // a screen (a toolbox's own page) gets the toolbox's raw output too, and its pictures when it asks; a chat door only
      // the rows, with pictures when it shows photos
      const r = await toolboxes.useTool(args, { pictures: toolPicturesFor(args, ctx, (id) => doorBridge?.canSendPhoto?.(id)), forScreen: ctx?.via === 'screen' });
      const tp = (k, p) => t(k, p, ctx?.lang ?? undefined);
      if (!r.ok) return { ...r, error: { code: r.code, message: toolboxRefusalText(r, tp) } };
      if (Array.isArray(r.items) && !r.items.length) return { ...r, message: tp('circle.bot.toolbox_none_found', { title: r.title ?? r.name }) };
      return toolChoicesReply(r, { threadId: choiceThreadOf(ctx), keeper: toolChoices, t: tp });
    },
    // the answer to "which one" after a list of things (the row's button, `/kies <n>`), in the person's own language
    pickThing: (args, ctx) => pickThing(args, ctx, (k, p) => t(k, p, ctx?.lang ?? undefined)),
    // "meer" under a shop's cards: the rest of that shop from the kept list, in the person's own language
    moreThings: (args, ctx) => makeMoreThings({ keeper: toolChoices, t: (k, p) => t(k, p, ctx?.lang ?? undefined) })(args, ctx),
    // which toolboxes are on, in words wherever it is painted (a screen too, never a bare tick): `/toolbox`'s own wording
    listTools: async (args, ctx) => {
      const r = await toolboxes.listTools(args);
      return { ...r, message: toolboxListLine(r?.toolboxes ?? [], (k, p) => t(k, p, ctx?.lang ?? undefined), { all: Boolean(args?.all) }) };
    },
    // switching a toolbox on or off opens or closes its page's door on this box
    addToolbox: async (args) => { const r = await toolboxes.addToolbox(args); await toolboxPages.sync(); return r; },
    removeToolbox: async (args) => { const r = await toolboxes.removeToolbox(args); await toolboxPages.sync(); return r; },
  }, toolsManifest);
  const doorCall = withAssistantOps({
    callSkill, threads, t, refusal: agent.doorRefusal,
    // `/vergeet`: a person's lines that came in through the inbox (and the replies to them) are kept as contact turns
    // too; they go with the rest of the conversation. A web person's id is their webid, the threads' key.
    conversation: {
      forget: async (person) => {
        const n = contactDms ? await contactDms.forgetPerson(person) : 0;
        walkLog({ kind: 'conversation-forgotten', contactTurns: n });   // how many, never whose
        return n;
      },
    },
    // feedback about the app: the link to add the feedback contact (the same card the apps seed), nothing forwarded
    feedback: { card: (process.env.ONDERLING_FEEDBACK_CONTACT_CARD ?? '').trim() || null, appUrl },
    // the planned overview: written by `/overzicht`, sent to the person's own door, never in their quiet hours
    announcer,
    intentions: {
      book: planned, sendToPerson: (id, m) => reach.sendToPerson(id, m), quietOf: (id) => threads.quietOf?.(id) || reminderSettings().quiet, tz: boxTz,
      // a reminder for everyone is a household row in the household's own circle (signed by this box, like the announce rows)
      householdScope: agent.householdCircleId ?? null,
      // `/gepland` reads what is coming from the household's items and its people
      sources: () => agent.reminderSources(), users: () => botUsers.list(),
    },
    admin: {
      screens,
      identityLink,
      householdInApp,
      circles: botCircles,
      stepUp,
      catalogue: doorCatalogue,
      users: () => botUsers.list(),
      admission,
      // a role changed (or a person left): Telegram's menu lists what each role has again
      revoke: (who) => botUsers.revoke(who),
      setRole: (who, role) => botUsers.setRole(who, role),
      // a changed roles preset changes what each person's Telegram menu lists
      onSettingChanged: (key) => {
        if (key === ROLES_KEY) commandMenus.publish();
        // the agenda link switched off: every link goes dark (the files dropped from the companion)
        if (key === CALENDAR_FEED_KEY && feeds) {
          (async () => {
            const v = (await callSkill('params', 'list-user-params', {}).catch(() => null))?.params?.find((x) => x.key === CALENDAR_FEED_KEY)?.value;
            if (calendarFeedFrom(v) === 'off') await feeds.endAll();
          })().catch(() => {});
        }
      },
      feeds,
      sendPrivately: (person, text, rememberAs) => reach.sendToPerson(person, { text, rememberAs, noPreview: true }),
      exports: exportShelf,
      // the export key's set and unlock from the admin's screen: the same core as `bin/export-key.mjs`, over this box's files
      exportKey: createExportKeyFile({
        files: {
          read: (name) => { try { return readFileSync(path.join(dataDir, name), 'utf8'); } catch (e) { if (e?.code === 'ENOENT') return null; throw e; } },
          write: (name, text) => writeFileSync(path.join(dataDir, name), text, { mode: 0o600 }),
          remove: (name) => rmSync(path.join(dataDir, name), { force: true }),
        },
      }),
      // a sealed file opens with the key the admin unlocked on the box (`bin/export-key.mjs unlock`); the import closes it
      unlockedKey: async () => { sweepUnlocked(); try { return unlockedSecret(readFileSync(path.join(dataDir, UNLOCKED_KEY_FILE), 'utf8')); } catch { return null; } },
      lockKey: async () => rmSync(path.join(dataDir, UNLOCKED_KEY_FILE), { force: true }),
      // the file's things written back through their own ops, each as its person (the host vouches, as its door does)
      importFile: (file) => importHousehold(file, {
        call: (app, op, args, ctx) => agent.callSkill(app, op, args, ctx), tier: agent.setDoorCaller,
        // the switches on this box's own rows: a person's week overview on; the household's announce row of that kind off
        switches: {
          overview: (id) => switchWeekOverview(planned, id, true),
          off: async (label) => {
            const row = planned.rows().find((r) => isAnnounceRow(r) && r.label === label);
            if (!row) return false;
            if (row.state === 'open') await planned.cancel(row.id);
            return true;
          },
        },
      }),
      // Telegram's own link: tapping it opens the bot and sends `/start <code>`.
      inviteLink: (code) => (tgBridge?.botUsername ? `https://t.me/${tgBridge.botUsername}?start=${code}` : null),
      status: async () => ({
        model: llm ? llmModel : null, door: 'codes', turns: turnLogMode ?? 'off',
        memory: agent.getParamValue?.(ASSISTANT_MEMORY_DEFAULT_KEY), users: (await botUsers.list()).length,
        unreachable: (await botUsers.list()).filter((u) => threads.unreachableOf(u.id)).length,
      }),
    },
  });
  doorCallRef.fn = doorCall;
  if (identityLink) {
    linkedTurn.verify = (turn) => identityLink.verifyTurn(turn);
    linkRevokeDoor.handle = async (payload) => {
      const r = await identityLink.revoked(payload?.revocation).catch(() => ({ ok: false, reason: 'error' }));
      walkLog({ kind: 'identity-link-revoke', ok: r.ok, ...(r.ok ? {} : { reason: r.reason }) });
    };
    // the linked admin's app hands the bot its companion (in the same act as its grant there): one call, a device
    // statement over the card, through this door's own call as the linked row — a member is refused there
    agent.exposeToPeers([linkedCompanionSkill({ link: identityLink, doorCall, id: LINKED_COMPANION_OP, log: walkLog })]);
  }
  // ONE place this box hears that an item it holds changed — its own write or a member's that landed — handed to each
  // consumer with the item before and after: the screens' nudge, the planned work's event rows.
  const changeConsumers = [];
  const heldStores = new Map();   // circle id → its store, read again when a circle is new here
  const changeFeed = createChangeFeed({
    storeFor: async (circleId) => {
      if (circleId === OWN_DEVICES_SCOPE) return agent.ownStore();
      if (!heldStores.has(circleId)) for (const c of await agent.heldCircleStores()) heldStores.set(c.scope, c.store);
      return heldStores.get(circleId) ?? null;
    },
    consumers: changeConsumers,
  });
  await changeFeed.seedAll((await agent.heldCircleStores()).map((c) => c.scope));
  if (feeds) {
    // an appointment changed: every agenda link is re-rendered (a burst is one push); and once now, at boot
    changeConsumers.push((change) => feeds.touched(change));
    feeds.pushAll().catch(() => {});
  }
  circleWrite.fn = (circleId, item, removedId) => (removedId ? changeFeed.removed(circleId, removedId) : changeFeed.own(circleId, item));
  itemLanded.fn = (circleId, item) => changeFeed.landed(circleId, item);
  if (screens) {
    // A household change reaches the connected screens as a nudge that names nothing; each reads again as its person.
    const nudge = createScreenNudge({
      listScreens: async () => (await agent.callSkill('household', 'listSurfaceGrants', {}))?.surfaces ?? [],
      send: (viewPubKey, payload) => agent.sendPeerMessage(viewPubKey, payload),
    });
    changeConsumers.push(() => nudge.touched());
    // The door's ops, to a connected screen: each call runs as the person its token names, through this door's own
    // call — the same gate as their typed line — and what a screen never gets is withheld at the kernel's door.
    const exposed = exposeDoorToScreens({ agent, catalogue: doorCatalogue.catalogue(), manifests: Object.values(doorCatalogue.manifestsByOrigin()), doorCall, users: botUsers });
    screenOffer.handle = async (from, payload) => {
      // a screen opened inside Telegram: its launch data instead of a link's nonce (the walk log never keeps the data)
      if (payload?.launch && typeof payload.launch === 'object') {
        const l = payload.launch;
        const r = await screens.launched({ from, viewPubKey: l.k, nonce: l.n, initData: l.initData });
        walkLog({ kind: 'screen-launch', ok: r.ok, ...(r.ok ? { to: String(r.person).slice(-4), ops: r.ops?.length ?? 0 } : { reason: r.reason }) });
        return;
      }
      const offer = parsePairingOffer(payload?.offer);
      // a toolbox's page over the relay names its toolbox and hands back its ticket, as a pasted one does (L1113): an offer
      // that names a toolbox is never granted as Basis's own screen
      const r = offer.ok ? await screens.offer({ from, viewPubKey: offer.viewPubKey, nonce: offer.nonce, label: offer.label, toolbox: offer.toolbox, ticket: offer.ticket }) : { ok: false, reason: offer.reason };
      // an offer is granted, or (the usual way) waits for the person's code, or was declined — each logs what it is
      walkLog({ kind: 'screen-offer', ok: r.ok, ...(!r.ok ? { reason: r.reason } : r.declined ? { declined: true } : { to: String(r.person).slice(-4), ...(r.pending ? { pending: true } : { ops: r.ops?.length ?? 0 }) }) });
    };
    walkLog({ kind: 'screens', exposed });
    // whether the grants lane folded after this boot: until it does, every screen token is refused as revoked (fail
    // closed) — the walk log says so, with how many screens hold a live grant (their keys' first characters)
    Promise.resolve(agent.surfaceGrantsReady?.()).then(async (ready) => {
      // ONCE: a toolbox page's grant from before the ticketed link (L1113) is ended and its person told how to reconnect
      if (ready === true) {
        try {
          const ended = await endPreTicketToolboxGrants({
            listGrants: async () => (await agent.callSkill('household', 'listSurfaceGrants', {}))?.surfaces ?? [],
            revokeView: async (viewPubKey) => (await agent.callSkill('household', 'revokeSurface', { viewPubKey }))?.revoked === true,
            notify: async (person, key, params) => { await reach.sendToPerson(person, { text: t(key, params, threads.langOf(person) ?? undefined) }); },
            marker: new VaultNodeFs(path.join(dataDir, 'screens-upgrade.json'), vaultPassphrase()),
            grantTtlMs: SURFACE_GRANT_TTL_MS,
          });
          if (ended.ran) walkLog({ kind: 'toolbox-grants-ended', ended: ended.ended });
        } catch (err) { console.warn('device-runner: the pre-ticket toolbox grants were not ended now; tried again at the next start:', err?.message ?? err); }
      }
      const live = ((await agent.callSkill('household', 'listSurfaceGrants', {}).catch(() => null))?.surfaces ?? []);
      walkLog({ kind: 'surface-grants', ready: ready === true, screens: live.map((g) => String(g.viewPubKey).slice(0, 8)) });
    }, (err) => walkLog({ kind: 'surface-grants', ready: false, error: String(err?.message ?? err).slice(0, 120) }));
  }
  tgRunner = createTelegramRunner({
    bridge: (doorBridge = multiplexBridges([tgBridge, inboxDoor.bridge])),
    catalogue: doorCatalogue.catalogue,
    manifestsByOrigin: doorCatalogue.manifestsByOrigin,
    // The door's own ops — a person's memory mode and language, the admin's app list, status and users — are
    // answered here, each after the host gate said yes at the op's level; the rest go on to the agent.
    t, lang: values.lang,
    callSkill: doorCall,
    admit: doorAdmit,
    threads,
    // What the model may draw on: a household bot's list entries; on a person's box, the door's self (the general one):
    // its own notes and the circles it is a member of, never a persona's.
    loadItems: isFunctionProfile ? loadListItems({ callSkill }) : loadAssistantItems({ callSkill, circles: () => agent.heldCircleStores(), self: 'default' }),
    ...(llm ? { llm, llmRoute, interpret: interpretToCommand } : {}),
    // Turns go into the walk log only when the operator asks, and then the people in the house are told.
    walkLog: turnLogFor(turnLogMode, walkLog),
    turnLogMode,
    // A household bot: its model is told about its household's lists (the template's words), each person sees their
    // own tools (a member's or the admin's), and the deterministic gate speaks the lists.
    ...(isFunctionProfile ? {
      // the model's lines and the gate's rules, generated from the template's lists (their names, their words)
      promptLines: botPromptLines(t),
      roleFor: (threadId) => doorAdmit.roleOf(threadId),
      scopeToRole: (catalogue, role) => scopeCatalogueToRole(catalogue, role, rolesPreset()),
      hintsFor: (threadId) => roleHintsFor(doorAdmit.roleOf(threadId), t, rolesPreset()),
      // one add per thing named ("melk en kaas" → two), whether the gate or the model chose the add
      expand: expandAdds({ t }),
      // the lists' words, then the words a toolbox's admin named (read live: adding or removing one changes them at once)
      gateRules: [toolChoiceGateRule(toolChoices), ...listsGateRules(values.lang, templateLists(t)), toolboxGateRule(() => toolboxes.wordsNow())],
      // the first message says what this bot does for this person, and how the reminders stand and change
      welcomeFor: ({ role, ops, t: tp }) => welcomeLines({ ops, role, lists: templateLists(t), t: tp ?? t, settings: reminderSettings(), toolboxLine: toolboxWelcomeLine(toolboxes.wordsNow(), tp ?? t) }),
      // without the model (off, or not answering): what does work, for this person — the word rules and the commands
      basicHelpFor: ({ ops, t: tp }) => basicModeLines({ ops, lists: templateLists(t), t: tp ?? t }),
      // `/help` for a person: their language, grouped, the admin's commands last (their level on the bot's map)
      // …and when the bot reminds, in the welcome's own line (the household's rules as they stand)
      helpLines: ({ commandMenu, opsById, t: tp }) => botHelpLines({ commandMenu, opsById, t: tp, reminders: { on: reminderSettings().reminders !== 'off', rules: reminderSettings().rules }, extraLines: toolboxHelpLines(toolboxes.wordsNow(), tp) }),
    } : {}),
  });
  await tgRunner.start();
  // Telegram's "Menu" button beside the typing box: the commands of each person's role (what `/help` lists)
  if (isFunctionProfile && tgBridge) {
    commandMenus.ref = createCommandMenus({
      setCommands: (commands, opts) => tgBridge.setCommands(commands, opts),
      catalogue: doorCatalogue.catalogue, scopeToRole: (catalogue, role) => scopeCatalogueToRole(catalogue, role, rolesPreset()),
      users: () => botUsers.list(), langOf: (id) => threads.langOf(id), t, lang: values.lang,
    });
    commandMenus.publish();
  }
  // A household bot writes first, too: reminders of what people dated, on each person's own door (the tick asks the
  // projection every few minutes; the household's switch and quiet hours are the admin's settings).
  if (isFunctionProfile) {
    const reminderTick = createReminderTick({
      sources: () => agent.reminderSources(), users: botUsers, threads, reach, t,
      // what was said: a done-mark per occurrence on the device log (sealed, kept across restarts)
      log: deviceLog,
      announcer,
      tz: boxTz,
      settings: reminderSettings,
      // the walk log keeps that a reminder went out (to whom, as the last digits; how many things) — never its words
      onSent: (e) => walkLog({ kind: 'reminder', ...(e.at ? { ts: e.at } : {}), to: String(e.personId).slice(-4), items: e.items, ok: e.ok, ...(e.reason ? { reason: e.reason } : {}), ...(Array.isArray(e.what) ? { what: e.what.map((w) => ({ kind: w.kind, id: String(w.id).slice(-6), slot: w.slot, ...(w.rule ? { rule: w.rule } : {}) })) } : {}) }),
    });
    hostTick.add('reminders', { every: reminderTick.every, run: () => reminderTick.pass() });
    // Planned work: each due row through the door AS its person (the gate, the role, the names apply), once. The switch
    // that used to live on thread rows becomes a row first.
    const moved = await moveOverviewSwitchesToRows({ threads, users: botUsers, book: planned });
    if (moved) walkLog({ kind: 'overview-rows', moved });
    // What a change tells others, as the household's own rows (in its circle's store, so its people can see them)
    const seeded = await seedAnnounceRows(planned, agent.householdCircleId).catch(() => 0);
    if (seeded) walkLog({ kind: 'announce-rows', seeded });
    const circleRows = createCircleRowGate({
      hostRef: agent.identity?.chat?.pubKey ?? null,
      circleKeyFor: (circleId) => agent.circleIdentityFor(circleId),
      rosterBinding: rosterBindingVerifier(callSkill),
      people: () => botUsers.list(),
    });
    const intentionRunner = createIntentionRunner({
      book: planned, log: deviceLog, tz: boxTz,
      // a circle row this box runs is claimed in its key's name first — another host of the circle then leaves it
      claimAs: agent.identity?.chat?.pubKey ?? null,
      withOrigin: (origin, fn) => writeOrigin.run(origin, fn),
      // a circle row runs here only as the household's announcer: nothing proves whom any other circle row names
      // a circle row runs only when its author signed it, the roster binds the key, and it acts as its author — a
      // person this box acts for (or the household, signed by the box itself, to announce)
      mayRun: (o, scope, row) => circleRows.mayRun(o, scope, row),
      // the announce row runs as the host itself (and only that op ever carries the host's mark); a person's row as that
      // person, through their own column of the door
      run: runRowThroughDoor({ door: doorCall, callerFor: (actsAs) => circleRows.callerFor(actsAs) }),
      // the walk log keeps what ran, for whom (the last digits) and how it went — never what it said
      onFired: (e) => walkLog({ kind: 'intention', ts: new Date().toISOString(), op: e.op, to: String(e.actsAs).slice(-4), row: String(e.row).slice(-6), slot: String(e.occurrence).split(':').slice(1).join(':') || null, outcome: e.outcome, ...(e.reason ? { reason: e.reason } : {}) }),
    });
    hostTick.add('intentions', { every: 60_000, run: () => intentionRunner.pass() });
    // ...and the rows a CHANGE fires (an event trigger), as the change happens
    changeConsumers.push((change, o) => intentionRunner.onChange(change, o));
    // The model route, watched: a model the provider stopped serving, or an account over its limit, reaches the admin
    if (built?.listModels) {
      modelWatch.ref = createModelWatch({
        listModels: built.listModels, model: built.model, fallback: built.fallbackModel, t,
        tellAdmin,
        // the key, checked by using it; a refusal goes to the box's alert chat (the admin's chat when it has none)
        probe: built.probe, secretName: 'PRIVATEMODE_API_KEY',
        alertBox: createBoxAlert({ token: process.env.BOX_ALERT_TG_TOKEN, chat: process.env.BOX_ALERT_TG_CHAT, name: hostname() }),
        log: walkLog,
      });
      hostTick.add('model-watch', { every: MODEL_WATCH_EVERY_MS, run: () => modelWatch.ref.check() });
    }
    hostTick.add('export-shelf', { every: exportShelf.every, atStart: exportShelf.atStart, run: () => exportShelf.writeNow() });
    // the box's updater asks for a fresh export before it changes anything (`bin/export-now.mjs`): answered here, by the
    // one process that holds the household's store
    const exportRequests = createExportRequestJob({ files: exportFiles, shelf: exportShelf });
    hostTick.add('export-request', { every: 1_000, run: () => exportRequests.run() });
    walkLog({ kind: 'reminders', on: remindersModeFrom(agent.getParamValue?.(REMINDERS_KEY)) === 'on' });
  }
  // A household bot (a function profile) starts with the household's lists — made once, when it has none. Never on a
  // person's node: their circle is theirs, and four lists would appear on every device of theirs.
  if (isFunctionProfile) {
    ensureHouseholdLists({ callSkill, t })
      .then(async (made) => {
        if (made.length) walkLog({ kind: 'household-template', lists: made.length, apps: doorCatalogue.apps() });
      })
      .catch((err) => console.warn(`device-runner: the household lists were not made (${err?.message ?? err})`));
  }
  if (bootstrapCode && tgBridge?.botUsername) console.log(`device-runner: …or open  https://t.me/${tgBridge.botUsername}?start=${bootstrapCode}`);
  walkLog({ kind: 'assistant', doors: [tgBridge ? 'telegram' : null, inboxDoor.bridge ? 'inbox' : null].filter(Boolean), admission: 'codes', bootstrap: bootstrapUids.length, llm: llm ? llmModel : null, apps, turns: turnLogMode ?? 'off' });
}

await hostTick.start();
walkLog({ kind: 'host-tick', jobs: hostTick.names() });

// ── What the operator needs to see ──────────────────────────────────────────────────────────────
const card = await callSkill('pinboard', 'getContactShareQr', {}).catch(() => null);
// `clock`: the zone the household's times are read and shown in (the role's TZ; a bare container is UTC).
walkLog({ kind: 'run', ts: new Date().toISOString(), shell: 'device', relay: relayUrl || null, telegram: !!tgToken, clock: process.env.TZ || Intl.DateTimeFormat().resolvedOptions().timeZone });
// what other agents' task requests reach on this node (ids only), so a walk — or an operator — reads it from the box
walkLog({ kind: 'peer-callable', accepts: agent.peer?.acceptsSkillCalls === true, skills: agent.peer?.callableSkills?.() ?? [] });
failedStarts.clear();   // the box came up: a run of failed starts (L1115) ends here
markBoxStarted(dataDir);   // written LAST: from now on a missing vault file here is a loss, not a first start
console.log(`\ndevice-runner: up — data in ${dataDir}`);
console.log(`  log       ${deviceLog.size} entr${deviceLog.size === 1 ? 'y' : 'ies'} restored from disk`);
console.log(`  wire      ${relayUrl || 'LOCAL ONLY (set ONDERLING_RELAY_URL to join the relay)'}`);
console.log(`  telegram  ${tgToken ? 'on' : 'off (no token)'}`);
// the address another node names this one by — e.g. the household's companion, when its owner grants this bot a place there
console.log(`  address   ${agent.identity?.chat?.pubKey ?? '—'}`);
if (card?.payload) {
  console.log('\n  This device as a contact — hand this to whoever should be able to write to you:\n');
  console.log(`    ${card.payload}\n`);   // log-content-ok: this box's contact card, for whoever runs it
}
console.log(`  walk log  ${walkLogFile}\n`);

const stop = async (code = 0) => {
  hostTick.stop();
  try { await tgRunner?.stop?.(); } catch { /* stopping is best-effort */ }
  // The stores write behind a short debounce (200 ms in the file adapters, 400 ms for the device log,
  // whose timer is unref'd and would not hold the process either). A stop that exits inside that window
  // loses the last change — a roster row learned a moment before a deploy's restart, and the box came
  // back not knowing a device it had just met (2026-09-14). The waiting saves are made now, and awaited.
  await flushPendingSaves();
  // …and say goodbye at the relay: the shutdown resolves once every socket's close has completed, so the relay stops
  // counting this box as a holder of its addresses BEFORE the process is gone — never a window in which a frame for
  // them is handed to a box that has stopped reading. Bounded per socket inside the transport.
  try { await agent.sa?.shutdown?.(); } catch { /* stopping is best-effort */ }
  process.exit(code);
};
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
// An op's result asked for a restart (restartRequired.js): this process is the box's former self, and the waist already
// refuses its writes. The box stops cleanly (saves flushed, sockets closed) and exits non-zero, as the Telegram watchdog
// does, so the container's restart policy starts it fresh. Phone twin: RestartRequiredScreen.js; the web reloads.
agent.onRestartRequired?.(({ cause }) => {
  console.error(`device-runner: ${cause ?? 'an op'} asked for a restart — stopping so the box starts again`);
  try { walkLog({ kind: 'restart-required', cause: cause ?? null }); } catch { /* the stop below is what matters */ }
  stop(1).catch(() => process.exit(1));
});

/** A frame's key names, two levels deep (`a`, `b.c`) — names only, for the testing-only shape log. */
function frameKeyNames(payload) {
  if (!payload || typeof payload !== 'object') return [];
  const out = [];
  for (const k of Object.keys(payload).sort()) {
    out.push(k);
    const v = payload[k];
    if (v && typeof v === 'object' && !Array.isArray(v)) for (const k2 of Object.keys(v).sort()) out.push(`${k}.${k2}`);
  }
  return out.slice(0, 40);
}
