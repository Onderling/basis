/**
 * A person's box with no circle open, composed as the box composes it (the real agent, the box's catalogue, the real
 * Telegram runner, a typed line):
 *  - a line that names no circle is answered in words that say a circle must be named (the locale's line, in the
 *    language of the box), never with a bare code;
 *  - what its assistant draws on is still there: the person's own store plus every circle they are a member of.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { InMemoryBridge } from '@onderling/chat-agent';
import { VaultNodeFs } from '@onderling/vault';
import { encodeGenericOpId } from '@onderling/app-manifest';
import { createRealHouseholdAgent } from '../../src/core/agent/realAgent.js';
import { createTelegramRunner } from '../../src/telegram/runner.js';
import { composeAssistantCatalogue } from '../../src/assistant/assistantCatalogue.js';
import { loadAssistantItems } from '../../src/v2/assistantEngine.js';
import { heldCircleSelf } from '../../src/v2/heldCircleSelf.js';
import { OWN_DEVICES_SCOPE } from '../../src/v2/grantsManifest.js';
import { tEn, tNl } from '../support/bundleTranslator.js';

const dirs = [];
const agents = [];
afterAll(async () => {
  for (const a of agents) await a?.stop?.().catch(() => {});
  for (const d of dirs) await rm(d, { recursive: true, force: true }).catch(() => {});
});

async function personBox(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'person-box-'));
  dirs.push(dir);
  await writeFile(path.join(dir, 'vault.passphrase'), randomBytes(32).toString('base64url'), { mode: 0o600 });
  const pass = await readFile(path.join(dir, 'vault.passphrase'), 'utf8');
  const agent = await createRealHouseholdAgent({
    ownerRootVault: new VaultNodeFs(path.join(dir, 'vault.json'), pass), chatVault: new VaultNodeFs(path.join(dir, 'chat-vault.json'), pass),
    householdPersistDb: { path: path.join(dir, 'household-items.json') }, seedDemoData: false, seedHousehold: false, t,
  });
  agents.push(agent);
  return agent;
}

describe('a person\'s box with no circle open', () => {
  for (const [lang, t] of [['en', tEn], ['nl', tNl]]) {
    it(`a typed line that names no circle is told, in words (${lang}), that a circle must be named`, async () => {
      const agent = await personBox(t);
      const { catalogue, manifestsByOrigin } = composeAssistantCatalogue({});
      const bridge = new InMemoryBridge({ id: 'telegram' });
      const runner = createTelegramRunner({
        bridge, catalogue, manifestsByOrigin, t, callSkill: (a, o, x, ctx) => agent.callSkill(a, o, x, ctx), allowedChatIds: '*',
        llm: { invoke: async () => null }, interpret: async () => null,
      });
      await runner.start();
      await bridge.simulateIncoming({ chatId: '42', text: '/add-to-list --list Boodschappen --text melk', sender: { bridgeUid: '42', displayName: 'Ann' } });
      await runner.idle('42');
      const said = bridge.outbox.map((m) => m.text).join('\n');
      expect(said).toContain(t('circle.circle_required'));
      expect(said).not.toMatch(/circle-required|circle\.circle_required/);
    }, 60_000);
  }

  it('the assistant draws on the own store and on every circle the person is a member of', async () => {
    const agent = await personBox(tEn);
    const own = (a, o, x) => agent.callSkill(a, o, x);
    expect((await own('household', encodeGenericOpId('household', 'add', 'note'), { body: 'de sleutel ligt onder de mat' }))?.ok).not.toBe(false);
    const circleId = (await own('pinboard', 'createGroupV2', { name: 'Keuken', rules: { text: 'Keuken' } }))?.groupId;
    expect(circleId).toBeTruthy();
    expect((await own('household', 'addItem', { circleId, type: 'shopping', text: 'brood' }))?.ok).not.toBe(false);

    expect((await agent.heldCircleStores()).find((c) => c.scope === circleId)?.self).toBe('default');
    const items = await loadAssistantItems({ callSkill: own, circles: () => agent.heldCircleStores() })();
    const texts = items.map((i) => i.text);
    expect(texts).toContain('de sleutel ligt onder de mat');
    expect(texts).toContain('brood');
  }, 60_000);

  it('the persona wall holds: a door bound to one self reads the notes and circles of that self, never of a persona', async () => {
    const asked = [];
    const callSkill = async (app, op, args) => {
      asked.push(args?.circleId ?? '(own)');
      const where = args?.circleId ?? 'own';
      return { ok: true, items: [{ id: `${where}-1`, text: `in ${where}` }] };
    };
    const circles = async () => [{ scope: 'c-home', self: 'default' }, { scope: 'c-werk', self: 'p-0123456789ab' }];
    const general = await loadAssistantItems({ callSkill, circles, self: 'default' })();
    expect(general.map((i) => i.text)).toEqual(expect.arrayContaining(['in own', 'in c-home']));
    expect(asked).not.toContain('c-werk');
    asked.length = 0;
    // a door bound to the persona: its circle only, and no own notes (the own scope is read as the general self)
    const werk = await loadAssistantItems({ callSkill, circles, self: 'p-0123456789ab' })();
    expect([...new Set(werk.map((i) => i.text))]).toEqual(['in c-werk']);
    expect(asked).not.toContain('c-home');
    expect(asked).not.toContain('(own)');
  });

  it('the own lists of the bound self are read too: an open entry of "My things" is in the items, a done one is not', async () => {
    const agent = await personBox(tEn);
    const own = (a, o, x) => agent.callSkill(a, o, x);
    expect((await own('lists', 'createList', { circleId: OWN_DEVICES_SCOPE, text: 'My things' }))?.ok).not.toBe(false);
    await own('lists', 'addToList', { circleId: OWN_DEVICES_SCOPE, list: 'My things', text: 'melk' });
    await own('lists', 'addToList', { circleId: OWN_DEVICES_SCOPE, list: 'My things', text: 'pakje posten' });
    expect((await own('lists', 'markListItemDone', { circleId: OWN_DEVICES_SCOPE, list: 'My things', item: 'pakje posten' }))?.ok).not.toBe(false);
    const texts = (await loadAssistantItems({ callSkill: own, circles: () => agent.heldCircleStores() })()).map((i) => i.text);
    expect(texts).toContain('melk');
    expect(texts.some((x) => /pakje/.test(x))).toBe(false);
  }, 60_000);

  it('fails closed: a circle whose self is not known is not read at all, never as the general self\'s', async () => {
    const asked = [];
    const callSkill = async (app, op, args) => { asked.push(args?.circleId ?? '(own)'); return { ok: true, items: [] }; };
    const circles = async () => [{ scope: 'c-home', self: 'default' }, { scope: 'c-who', self: null }, { scope: 'c-blank' }];
    await loadAssistantItems({ callSkill, circles, self: 'default' })();
    expect(asked).toContain('c-home');
    expect(asked).not.toContain('c-who');
    expect(asked).not.toContain('c-blank');
  });

  it('a circle the agent holds but cannot place with a self is marked as no self\'s', () => {
    const selfOf = heldCircleSelf({ personaOf: (id) => (id === 'c-werk' ? 'p-0123456789ab' : undefined), general: ['c-home'] });
    expect(['c-home', 'c-werk', 'c-who'].map(selfOf)).toEqual(['default', 'p-0123456789ab', null]);
  });
});

