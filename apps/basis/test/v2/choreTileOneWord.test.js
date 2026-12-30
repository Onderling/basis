// ONE WORD FOR A TASK ON EVERY TILE: the same chore read "Taak" on the tile of the person whose own device answered
// (its bubble keeps what the line said, `said`) and "Klusje" on the other members' tiles (the household bot's own text,
// because `said` did not travel). Both tiles now word the line from what it said, with the noun the declaring manifest
// names (`noun.task`); the bot's own text stays the bubble's. Through the real chat rail (sign, fan, verify, land), the
// box's circle door bridge and the tile projection.
import { describe, it, expect, beforeAll } from 'vitest';
import { AgentIdentity } from '@onderling/core';
import { VaultMemory } from '@onderling/vault';
import { initLocalisation, t } from '../../src/localisation.js';
import { EventLog } from '../../src/eventLog.js';
import { makeChatRail } from '../../src/v2/chatRail.js';
import { buildTilePreviews } from '../../src/v2/circleTilePreviews.js';
import { createCircleDoors } from '../../src/v2/circleDoor.js';

beforeAll(async () => { await initLocalisation({ lng: 'nl' }); });
const tn = (k, o) => t(k, o, 'nl');

async function railOf() {
  const identity = await AgentIdentity.generate(new VaultMemory());
  const log = new EventLog({ initial: [], muted: [] });
  const rail = makeChatRail({ eventLog: log, circleIdentityFor: async () => identity, myRef: identity.pubKey, callSkill: async () => null, verifyBinding: async () => true });
  return { rail, log, ref: identity.pubKey };
}
const subtitleOf = (events) => buildTilePreviews({ events, circles: [{ id: 'c1' }], t: tn, actorLabel: () => null }).c1?.subtitle ?? null;

describe('a task reads one word on every tile', () => {
  it("the bot's line about a claimed task, landed at another member, is worded on their tile as on the answering device's", async () => {
    const said = { key: 'circle.reply.chore_claimed', vars: { title: 'Lamp' } };
    const text = tn('circle.reply.chore_claimed', { title: 'Lamp', when: '' });
    // the answering device: its own bubble keeps what the line said
    const own = { id: 'm-own', ts: 1000, type: 'chat-message', actor: 'bot', payload: { circleId: 'c1', text, actor: 'bot', said } };
    const mine = subtitleOf([own]);
    expect(mine).toBe("Taak 'Lamp' is opgepakt.");
    // the bot that said it in the circle, and the member it reaches
    const bot = await railOf();
    const member = await railOf();
    const { statement } = await bot.rail.appendMessage('c1', { msgId: 'm-bot', ts: 1000, text, said });
    const landed = await member.rail.ingest('c1', statement);
    expect(landed.ok, landed.reason).toBe(true);
    expect(subtitleOf([landed.entry]), "the member's tile shows the bot's own word").toBe(mine);
  });

  it('what travels is only the plain fact: who a read names (you, a name) stays with the device that read it', async () => {
    const bot = await railOf();
    const member = await railOf();
    const who = { key: 'circle.reply.who_held', vars: { title: 'Lamp' }, who: [{ you: true }] };
    const { statement } = await bot.rail.appendMessage('c1', { msgId: 'm-who', ts: 1000, text: 'Lamp: jij', said: who });
    expect(statement.body.payload.said, 'a fact naming who left the device').toBeUndefined();
    const odd = { key: 'circle.reply.chore_claimed', vars: { title: 'Lamp', extra: { deep: 1 } }, junk: 'x' };
    const { statement: s2 } = await bot.rail.appendMessage('c1', { msgId: 'm-odd', ts: 1001, text: 'x', said: odd });
    expect(s2.body.payload.said).toEqual({ key: 'circle.reply.chore_claimed', vars: { title: 'Lamp' } });
  });

  it("the box's circle door hands what its line said to the post that signs it", async () => {
    const posted = [];
    let bridge = null;
    const doors = createCircleDoors({
      roster: async () => [{ webid: 'alice', role: 'member' }], botRef: () => 'bot-ref', botHandle: () => 'huisbot', setDoorCaller: async () => {},
      post: async (circleId, text, said) => { posted.push({ circleId, text, said }); },
      makeRunner: async ({ bridge: b }) => { bridge = b; b.onMessage(() => {}); return { start: async () => {}, stop: async () => {}, idle: async () => {} }; },
    });
    expect(await doors.landed({ circleId: 'c1', msgId: 'm1', authorRef: 'alice', text: '@huisbot ik doe de lamp' }), 'the line went to the door').toBe(true);
    const said = { key: 'circle.reply.chore_claimed', vars: { title: 'Lamp' } };
    await bridge.sendReply({ chatId: 'c1', text: 'Klusje', said });
    expect(posted).toEqual([{ circleId: 'c1', text: 'Klusje', said }]);
  });
});
