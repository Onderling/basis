/**
 * Self-test for lint-chat-hint-args: red on a chat op whose English or Dutch hint does not name a required argument,
 * silent on optional params, on ops without a chat surface and on internal ops; an ALLOW entry that is named now is
 * stale (the list only shrinks); green on the real tree.
 */
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { auditHintArgs, hintArgMessages, names } from './lint-chat-hint-args.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const params = [{ name: 'groupId', required: true }, { name: 'msgId' }];
const m = (hint) => ({ app: 'pinboard', operations: [
  { id: 'fan', params, surfaces: { chat: { hint } } },
  { id: 'quiet', params, surfaces: { slash: { command: '/q' } } },
  { id: 'machinery', params, surfaces: { internal: true } },
] });

describe('lint-chat-hint-args', () => {
  it('a hint that does not name a required argument is red; optional, chatless and internal ops are not asked', () => {
    expect(auditHintArgs([m('Send it to a circle.')], {}, new Set())).toEqual({ unnamed: ['pinboard:fan:groupId'], stale: [] });
    expect(auditHintArgs([m('Send it to a circle (groupId).')], {}, new Set())).toEqual({ unnamed: [], stale: [] });
  });
  it('a Dutch hint is held to the same rule', () => {
    const nl = { pinboard: { fan: { text: 'Stuur het naar een kring.', doc: 'd' } } };
    expect(auditHintArgs([m('Send it to a circle (groupId).')], nl, new Set()).unnamed).toEqual(['pinboard:fan:groupId (nl)']);
  });
  it('a name counts only as a whole word', () => {
    expect(names('the groupIds of all', 'groupId')).toBe(false);
    expect(names('pass groupId, then', 'groupId')).toBe(true);
    expect(names('a min-trust level', 'trust')).toBe(false);
  });
  it('an allowed entry that is named now is stale', () => {
    expect(auditHintArgs([m('groupId')], {}, new Set(['pinboard:fan:groupId'])).stale).toEqual(['pinboard:fan:groupId']);
  });
  it('the red lines name the guard line of a stale entry and say what to do', () => {
    const selfText = "export const ALLOW = new Set([\n  'pinboard:fan:groupId',\n]);";
    const msg = hintArgMessages({ unnamed: ['lists:addToList:text'], stale: ['pinboard:fan:groupId'] }, { selfText }).join('\n');
    expect(msg).toMatch(/scripts\/lint-chat-hint-args\.mjs:2: pinboard:fan:groupId/);
    expect(msg.match(/Fix: /g).length).toBe(2);
  });
  it('is green on the current tree', () => {
    const r = spawnSync(process.execPath, [path.join(HERE, 'lint-chat-hint-args.mjs')], { encoding: 'utf8' });
    expect(r.stdout + r.stderr).toMatch(/required arguments/);
    expect(r.status).toBe(0);
  });
});
