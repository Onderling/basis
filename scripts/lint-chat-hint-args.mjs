#!/usr/bin/env node
/**
 * lint-chat-hint-args — every op a model is offered names each of its REQUIRED arguments in the hint the model reads.
 *
 * The model is handed a chat op as its hint (`surfaces.chat.hint`, or the Dutch one in `chat-hints.nl.json` on a Dutch
 * thread) plus a schema of the params' names and kinds, with no words for what goes in them. A hint that never names a
 * required argument leaves the model to guess what to put there, and the op check of 2026-12-31 found the guesses
 * going wrong (a `msgId` the handler needs, a `groupId` it refuses without). So: for every op with a chat surface that
 * is not `surfaces.internal`, each param declared `required` appears by its name, as a word, in the English hint, and
 * in the Dutch hint where the op has one.
 *
 * What this does NOT check, honestly: that a param the handler needs is DECLARED required (no static map from a
 * handler's refusal to its op exists), nor that the words around the name are true. Those stay a reading matter.
 *
 * The ALLOW list holds the `<app>:<opId>:<param>` not named yet. It only SHRINKS: an entry that is named now, or whose
 * op or param is gone, is red, so the list is cleaned as hints are fixed.
 *
 * Usage: node scripts/lint-chat-hint-args.mjs   (runs inside `npm run guards`)
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);
const NL = 'apps/basis/src/locales/chat-hints.nl.json';
const SELF = 'scripts/lint-chat-hint-args.mjs';

// Not named yet. Shrinks only.
export const ALLOW = new Set([
  'tasks:addTask:text', 'tasks:claimTask:id', 'tasks:confirmClaim:id', 'tasks:completeTask:id',
  'tasks:removeTask:id', 'tasks:attachTaskGrant:taskId', 'tasks:reassignTask:id', 'tasks:reassignTask:newAssignee',
  'tasks:submitTask:id', 'tasks:approveTask:id', 'tasks:rejectTask:id', 'tasks:resolveClaim:taskId',
  'tasks:resolveClaim:decision', 'tasks:approveSubtaskRequest:requestId', 'tasks:declineSubtaskRequest:requestId',
  'tasks:approveSubtaskProposal:proposalId', 'tasks:declineSubtaskProposal:proposalId', 'tasks:editTask:id',
  'tasks:provisionMyCircle:name', 'tasks:setMyAvailability:cellKey', 'tasks:setAvailabilityOptIn:on',
  'tasks:acceptSchedule:slotKey', 'tasks:addSubtask:parentTaskId', 'tasks:addSubtask:text',
  'tasks:proposeSubtask:parentTaskId', 'tasks:proposeSubtask:text', 'tasks:forceSpawnSubtask:parentTaskId',
  'tasks:forceSpawnSubtask:text', 'tasks:forceSpawnSubtask:reason',
  'household:addItem:text', 'household:addItem:text (nl)', 'household:listOpenItems:type (nl)',
  'household:removeItem:match', 'household:removeItem:match (nl)', 'household:registerName:text',
  'household:registerName:text (nl)',
  'pinboard:postRequest:text', 'pinboard:respondToItem:itemId', 'pinboard:respondToItem:body',
  'pinboard:cancelRequest:requestId', 'pinboard:assignLend:itemId', 'pinboard:assignLend:borrowerWebid',
  'pinboard:markReturned:requestId', 'pinboard:leaveGroup:groupId', 'pinboard:getItemTree:itemId',
  'pinboard:startDm:webid', 'pinboard:addContact:webid', 'pinboard:setContactTrust:webid',
  'pinboard:setContactHidden:webid', 'pinboard:setContactHidden:hidden', 'pinboard:ignoreMessageRequest:from',
  'pinboard:decideOfferingAsk:id', 'pinboard:decideOfferingAsk:verdict', 'pinboard:withdrawSharedCard:token',
  'pinboard:setContactPersona:webid', 'pinboard:setContactPersonKey:webid', 'pinboard:setContactPersonKey:personKey',
  'pinboard:joinGroupWizard:invite', 'pinboard:acceptGroupRules:groupId', 'pinboard:geocode:query',
  'pinboard:setMyDisplayName:displayName', 'pinboard:getCircleStoragePolicy:groupId',
  'pinboard:setCircleStoragePolicy:groupId', 'pinboard:setCircleStoragePolicy:storagePolicy',
  'pinboard:dismissRemovedCircle:groupId', 'pinboard:redeemMembershipCode:groupId',
  'pinboard:verifyMembershipCodeForPeer:groupId', 'pinboard:verifyMembershipCodeForPeer:requesterWebid',
  'pinboard:recordRemoteRedemption:groupId', 'pinboard:acknowledgeCaretaker:groupId',
  'pinboard:setMemberRole:groupId', 'pinboard:setMemberRole:memberWebid', 'pinboard:setMemberRole:role',
  'pinboard:removeMember:groupId', 'pinboard:listGroupRoster:groupId', 'pinboard:getCurrentMembershipCode:groupId',
  'pinboard:rotateMyGroupCode:groupId', 'pinboard:editGroupRules:groupId', 'pinboard:recordGroupRulesUpdate:groupId',
  'pinboard:recordGroupRulesUpdate:version', 'pinboard:recordRosterSeed:groupId',
  'pinboard:getGroupRulesUpdateStatement:groupId', 'pinboard:postAnnouncement:groupId',
  'pinboard:postAnnouncement:text', 'pinboard:acceptResponder:requestId', 'pinboard:acceptResponder:responderWebid',
  'pinboard:broadcastCircleGovernance:groupId', 'pinboard:broadcastCircleGovernance:event',
  'pinboard:broadcastCircleKeyStatement:groupId', 'pinboard:broadcastCircleKeyStatement:event',
  'pinboard:broadcastCircleMembership:groupId', 'pinboard:broadcastCircleChatStatement:groupId',
  'pinboard:broadcastCircleChatStatement:event', 'pinboard:broadcastCircleItems:groupId',
  'pinboard:broadcastCircleItems:event', 'pinboard:broadcastCircleMedia:groupId',
  'pinboard:broadcastCircleMedia:key', 'pinboard:askCircleMedia:groupId', 'pinboard:askCircleMedia:key',
  'pinboard:askCircleMedia:digest', 'pinboard:askCircleMedia:to', 'pinboard:broadcastCircleRecipe:groupId',
  'pinboard:recordCircleAddressAnnouncement:groupId', 'pinboard:recordCircleAddressAnnouncement:memberWebid',
  'pinboard:recordCircleAddressAnnouncement:circleAddress',
  'pinboard:recordCircleAddressAnnouncement:circleAddressProof',
  'folio:verifyPodState:relPath', 'folio:readNote:path', 'folio:downloadFile:path', 'folio:searchNotes:query',
  'calendar:addEvent:title', 'calendar:addEvent:when', 'calendar:rsvpAccept:id', 'calendar:rsvpDecline:id',
  'calendar:rsvpTentative:id', 'calendar:cancelEvent:id', 'calendar:updateEvent:id', 'calendar:searchEvents:query',
  'lists:createList:text', 'lists:createList:text (nl)', 'lists:addToList:text', 'lists:markListItemDone:item',
  'lists:makeChore:item', 'lists:makeChore:item (nl)', 'lists:entryReminders:item', 'lists:entryReminders:item (nl)',
  'lists:entryReminders:reminders (nl)', 'lists:shopVisit:shop (nl)', 'lists:removeFromList:item',
  'agents:setAgentSkillExposure:agentId', 'agents:setAgentSkillExposure:skillId',
  'agents:setAgentSkillExposure:exposed', 'agents:getAgentSkillExposure:agentId', 'agents:setProfileProperty:id',
  'agents:setProfileProperty:key', 'agents:getProfileProperties:id', 'agents:setProfileDriver:id',
  'agents:setProfileDriver:key', 'agents:removeProfileDriver:id', 'agents:getProfileDrivers:id',
  'agents:setProfileCircleMembership:id', 'agents:setProfileCircleMembership:circleId',
  'agents:removeProfileCircleMembership:id', 'agents:removeProfileCircleMembership:circleId',
  'agents:setProfileDisclosure:id', 'agents:setProfileDisclosure:contextId', 'agents:setProfileDisclosure:key',
  'agents:getProfileDisclosure:id', 'agents:getPersonaView:id', 'agents:getPersonaRelease:id',
  'agents:getPersonaRelease:contextId', 'agents:restoreDataVersion:circleId',
]);

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Whether `text` names `param` as a word (a dotted or hyphenated name counts whole; case does not matter). */
export function names(text, param) {
  return new RegExp(`(^|[^\\w-])${escape(param)}($|[^\\w-])`, 'i').test(String(text ?? ''));
}

/**
 * @param {object[]} manifests
 * @param {object} nlBundle  the Dutch hints (`chat-hints.nl.json`)
 * @param {Set<string>} [allow]
 * @returns {{unnamed: string[], stale: string[]}}  unnamed entries read `<app>:<opId>:<param>` plus ` (nl)` for the Dutch
 */
export function auditHintArgs(manifests, nlBundle, allow = ALLOW) {
  const unnamed = []; const seen = new Set();
  for (const m of manifests) {
    for (const op of m?.operations ?? []) {
      const s = op?.surfaces ?? {};
      if (!s.chat || s.internal === true) continue;
      const nl = nlBundle?.[m.app]?.[op.id]?.text;
      for (const p of op.params ?? []) {
        if (!p?.required) continue;
        const key = `${m.app}:${op.id}:${p.name}`;
        const missing = [];
        if (!names(s.chat.hint, p.name)) missing.push(key);
        if (typeof nl === 'string' && !names(nl, p.name)) missing.push(`${key} (nl)`);
        for (const k of missing) { seen.add(k); if (!allow.has(k)) unnamed.push(k); }
      }
    }
  }
  const stale = [...allow].filter((k) => !seen.has(k));
  return { unnamed, stale };
}

/** The red lines: what is wrong, where, and what to do instead. */
export function hintArgMessages({ unnamed, stale }, { selfText = '' } = {}) {
  const lineOf = (needle) => { const i = String(selfText).split('\n').findIndex((l) => l.includes(needle)); return i < 0 ? 1 : i + 1; };
  const out = [];
  if (unnamed.length) {
    out.push('✖ lint:chat-hint-args — a chat op whose hint does not name a required argument:');
    for (const k of unnamed) out.push(`  ${k}`);
    out.push(`  Fix: say in the op's surfaces.chat.hint (and its Dutch text in ${NL}, " (nl)") what goes in that argument, naming it.`);
  }
  if (stale.length) {
    out.push('✖ lint:chat-hint-args — named now (or gone), but still on ALLOW:');
    for (const k of stale) out.push(`  ${SELF}:${lineOf(`'${k}'`)}: ${k}`);
    out.push('  Fix: take each off ALLOW (the list only shrinks).');
  }
  return out;
}

async function main() {
  const { allManifests } = await import(pathToFileURL(path.join(ROOT, 'apps/basis/src/v2/manifestSources.js')).href);
  const nl = JSON.parse(readFileSync(path.join(ROOT, NL), 'utf8'));
  const r = auditHintArgs(allManifests(), nl);
  if (r.unnamed.length || r.stale.length) {
    for (const l of hintArgMessages(r, { selfText: readFileSync(path.join(ROOT, SELF), 'utf8') })) console.error(l);
    process.exit(1);
  }
  console.log(`✓ lint:chat-hint-args: every chat op's hint names its required arguments (${ALLOW.size} still allowed, shrinking).`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
