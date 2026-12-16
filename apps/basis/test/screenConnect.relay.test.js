/**
 * A PERSON CONNECTS A SCREEN TO THE BOT, FOR REAL: the box runner as a household bot (its own process), a person
 * admitted through the bot's inbox (the first, so its admin), and a screen on its own agent — over a real relay.
 *
 * The person asks for `/scherm` and gets a one-time link; the screen sends its offer (its key, the link's nonce) to
 * the bot's address; the person is asked, privately, with the code the screen shows, and says yes; the bot grants that key the person's role column, each token signed by the bot and acting as the
 * person, delivers it to the screen, and tells the person in their own chat. The same nonce a second time is not
 * granted again. Then the screen ACTS: a second screen, a full agent as a browser view is, calls the bot's ops with the tokens it was
 * granted (the kernel's own task exchange, carried on both secure channels): as the person, only the declared
 * params, refused for a key that was not granted, and refused once the person drops the screen.
 */
import { sendBypassingTheGate } from '../../e2e-journeys/journeys/_app.mjs';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, until, teardown } from './support/pairRealAgents.js';
import { decodeContactCard as decodeCardBody } from '@onderling-app/pinboard/lib/contactCard';
import { encodePairingOffer, acceptConnectionGrant, CONNECTION_GRANT_SUBTYPE } from '../src/v2/connectionPairing.js';
import { parseScreenLink } from '../src/v2/botScreens.js';
import { screenCode } from '../src/v2/screenDoor.js';
import { DataPart } from '@onderling/core';
import { VaultMemory } from '@onderling/vault';
import { createSecureAgent } from '@onderling/secure-agent';
import { createScreenView, screenAddressFor } from '../src/v2/screenView.js';
import { addBoxCard } from './support/addBoxCard.js';

const RUNNER = fileURLToPath(new URL('../bin/device-runner.mjs', import.meta.url));
const cardFrom = (stdout) => { const m = /onderling-contact:\/\/([A-Za-z0-9_-]+)/.exec(stdout); return m ? decodeCardBody(m[1]) : null; };
/** Ann answers the bot's "a screen wants to connect — code X" with yes, in her own door (the inbox is private). */
const answerYes = async (ann, peerAddr, code, said) => {
  // the question arrives (its buttons carry the codes; the inbox shows the words), then she picks the one her screen shows.
  // Its own words, not "koppelen": the line with the link says that too, and a yes sent on it overtook the screen's offer
  const asked = await until(async () => ((await said()).some((t) => /Welke code staat op dat scherm|Which code does that screen show/.test(t)) ? true : null), { timeout: 30_000, step: 500 });
  if (!asked) return false;
  await ann.contactThreadChannel.sendTurn({ peerAddr, threadId: peerAddr, text: `/koppelen ${code}` }).sent;
  return true;
};
const botSaid = async (node) => (await node.contactThreadChannel.rehydrateAll()).filter((t) => t.origin === 'bot').map((t) => t.text);

// the screen view speaks through its OWN secure agent (screenView's sendToBot, the gate's declared exception); a test
// node stands in for it here, so its offer goes the same way: around the app agent's gate
const SCREEN_WHY = 'a test node stands in for the screen view, which sends through its own secure agent';
describe('a person connects a screen to the bot over the relay', () => {
  let relay; let dataDir; let child; let out = ''; let ann; let screen;
  // every walk-log line of the runner (it writes walk-log-*.jsonl in its data dir) whose kind names the screen, the
  // grant, the point or the spine outbox — what a failed grant prints, so a red in CI names where the grant stopped
  const walkWhy = () => { try { return readdirSync(dataDir).filter((f) => f.startsWith('walk-log-')).flatMap((f) => readFileSync(path.join(dataDir, f), 'utf8').split('\n')).filter((l) => /screen|grant|point|spine|primary|unrouted|token-refused|contact-turn|inbox|admission|door/.test(l)).slice(-25).join('\n'); } catch (e) { return `(no walk log: ${e.message})`; } };
  const heard = (node) => JSON.stringify((node?.received ?? []).map((m) => m.payload?.subtype ?? m.payload?.type ?? '?').slice(-15));
  // the runner writes walk-log-*.jsonl in its data dir: the screen's, the grant's and the person's turns
  const walkTail = () => { try { return readdirSync(dataDir).filter((f) => f.startsWith('walk-log-')).map((f) => readFileSync(path.join(dataDir, f), 'utf8')).join('').split('\n').filter((l) => /screen|unrouted|contact-turn|grant/.test(l)).slice(-12).join('\n'); } catch (e) { return `(no walk log: ${e.message})`; } };

  beforeAll(async () => {
    relay = await startJourneyRelay();
    dataDir = mkdtempSync(path.join(tmpdir(), 'basis-bot-screen-'));
    child = spawn(process.execPath, [RUNNER, '--data-dir', dataDir], {
      env: {
        PATH: process.env.PATH, HOME: dataDir,
        ONDERLING_RELAY_URL: relay.url, BASIS_VAULT_PASSPHRASE: 'test-only-passphrase',
        ONDERLING_PROFILE_KIND: 'function', ONDERLING_PRIMARY_DEVICE: '0',
        BASIS_APP_URL: 'https://basis.example/app',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout.on('data', (b) => { out += String(b); });
    child.stderr.on('data', (b) => { out += String(b); });
    const up = await until(async () => (out.includes('device-runner: up') ? true : null), { timeout: 90_000, step: 250 });
    expect(up, `the runner never came up:\n${out.slice(-1500)}`).toBe(true);
    ann = await bootRealAgentNode('ann', { contactChannel: true });
    screen = await bootRealAgentNode('screen');
    await connectNodesOverRelay([ann, screen], { relayUrl: relay.url });
  }, 180_000);

  afterAll(async () => {
    try { child?.kill('SIGTERM'); } catch { /* gone */ }
    await teardown(ann, screen);
    try { await relay?.close?.(); } catch { /* */ }
    try { rmSync(dataDir, { recursive: true, force: true }); } catch { /* */ }
  });

  it('/scherm → a link; the screen\'s offer → the person\'s column, acting as them; the person is told; once only', async () => {
    const card = cardFrom(out);
    expect(card?.peerAddr, 'the runner printed no card').toBeTruthy();
    const send = (text, extra = {}) => ann.contactThreadChannel.sendTurn({ peerAddr: card.peerAddr, threadId: card.peerAddr, text, ...extra }).sent;
    const code = /\/start ([0-9a-f]{16}-[0-9a-f]{12})/.exec(out)?.[1];
    await addBoxCard(ann, out);
    await send(`/start ${code}`);
    expect(await until(async () => ((await botSaid(ann)).length >= 1 ? true : null), { timeout: 30_000, step: 500 }), `not admitted:\n${out.slice(-1200)}`).toBe(true);

    await send('/scherm link');   // Ann is the admin: the link on request
    const linkLine = await until(async () => (await botSaid(ann)).find((t) => t.includes('#scherm=')) ?? null, { timeout: 30_000, step: 500 });
    expect(linkLine, `no /scherm link came back:\n${out.slice(-1500)}`).toBeTruthy();
    const link = parseScreenLink(/https?:\/\/\S+/.exec(linkLine)[0]);
    expect(link).toMatchObject({ ok: true, relayUrl: relay.url });
    expect(link.botAddress).toBe(card.peerAddr);

    // the screen: its own key, the link's nonce, its offer to the bot's address over the relay
    const viewPubKey = screen.pubKey;
    const asking = (await botSaid(ann)).length;
    await sendBypassingTheGate(screen, link.botAddress, { subtype: 'screen-offer', offer: encodePairingOffer({ viewPubKey, relayUrl: relay.url, nonce: link.nonce, label: 'laptop' }) }, { reason: SCREEN_WHY });
    // nothing is granted until Ann says yes, privately, to the code the screen shows
    expect(await answerYes(ann, card.peerAddr, await screenCode(viewPubKey, link.nonce), async () => (await botSaid(ann)).slice(asking)), `no question with the code:\n${out.slice(-1500)}`).toBe(true);
    const grant = await until(async () => screen.received.find((m) => m.payload?.subtype === CONNECTION_GRANT_SUBTYPE)?.payload ?? null, { timeout: 30_000, step: 500 });
    expect(grant, `no grant reached the screen — the screen heard: ${heard(screen)}; the bot last said to Ann: ${JSON.stringify((await botSaid(ann)).slice(-4))}; the box's walk log:\n${walkWhy()}\n— its output:\n${out.slice(-1500)}`).toBeTruthy();
    // the offer that went pending (a question, not yet a grant) is logged as such — it once threw on the missing ops
    expect(out, 'the box threw on a pending screen offer').not.toMatch(/screen-offer failed/);
    const walks = (() => { try { return readdirSync(dataDir).filter((f) => f.startsWith('walk-log-')).flatMap((f) => readFileSync(path.join(dataDir, f), 'utf8').split('\n')).filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }); } catch { return []; } })();
    expect(walks.some((e) => e?.kind === 'screen-offer' && e.ok === true && e.pending === true), 'no walk-log line for the pending offer').toBe(true);
    const accepted = acceptConnectionGrant(grant, { nonce: link.nonce, viewPubKey });
    expect(accepted.ok, JSON.stringify(accepted)).toBe(true);
    expect(accepted.issuer).toBe(link.botAddress);
    const skills = accepted.tokens.map((tk) => tk.skill);
    expect(skills).toContain('lists.addToList');
    expect(skills).toContain('assistant.assistant-overview');
    // Ann came in on the bootstrap code: she is the admin, and her screen gets the admin's lists column — but not the
    // admin's `/apps`, nor what a screen never gets
    expect(skills).toContain('lists.removeList');
    for (const forbidden of ['assistant.assistant-screen', 'assistant.assistant-screens', 'assistant.assistant-screen-approve', 'assistant.assistant-import', 'assistant.assistant-apps']) expect(skills).not.toContain(forbidden);
    // what changes who is in is on the admin's screen, held for a yes in their own chat
    for (const held of ['assistant.assistant-role', 'assistant.assistant-revoke', 'assistant.assistant-invite', 'assistant.assistant-cohort', 'assistant.assistant-rotate']) expect(skills).toContain(held);
    // the admin's reads, settings and export now are on the admin's screen (Fable's list)
    for (const allowed of ['assistant.assistant-users', 'assistant.assistant-export']) expect(skills).toContain(allowed);
    const actingAs = new Set(accepted.tokens.map((tk) => tk.constraints?.actingAs));
    expect(actingAs.size, 'every token acts as one person').toBe(1);
    expect([...actingAs][0]).not.toBe(link.botAddress);

    // the person is told, in their own chat
    const told = await until(async () => ((await botSaid(ann)).some((t) => /scherm gekoppeld|connected a screen/i.test(t)) ? true : null), { timeout: 30_000, step: 500 });
    expect(told, 'the person was not told a screen was connected').toBe(true);

    // the same nonce again: not granted a second time
    const before = screen.received.filter((m) => m.payload?.subtype === CONNECTION_GRANT_SUBTYPE).length;
    await sendBypassingTheGate(screen, link.botAddress, { subtype: 'screen-offer', offer: encodePairingOffer({ viewPubKey, relayUrl: relay.url, nonce: link.nonce }) }, { reason: SCREEN_WHY });
    await new Promise((r) => setTimeout(r, 3000));
    expect(screen.received.filter((m) => m.payload?.subtype === CONNECTION_GRANT_SUBTYPE).length).toBe(before);
  }, 150_000);

  it('the screen acts over the relay: as the person, declared params only; another key and a dropped screen are refused', async () => {
    const card = cardFrom(out);
    const send = (text) => ann.contactThreadChannel.sendTurn({ peerAddr: card.peerAddr, threadId: card.peerAddr, text }).sent;
    const seen = (await botSaid(ann)).length;
    await send('/scherm link');   // Ann is the admin: the link on request
    const linkLine = await until(async () => (await botSaid(ann)).slice(seen).find((t) => t.includes('#scherm=')) ?? null, { timeout: 30_000, step: 500 });
    const link = parseScreenLink(/https?:\/\/\S+/.exec(linkLine)[0]);

    // a second screen, a full agent as a browser view is: its own key, its offer, the grant it receives
    const view = await bootRealAgentNode('screen2');
    const thief = await bootRealAgentNode('thief');
    await connectNodesOverRelay([view, thief], { relayUrl: relay.url });
    try {
      await sendBypassingTheGate(view, link.botAddress, { subtype: 'screen-offer', offer: encodePairingOffer({ viewPubKey: view.pubKey, relayUrl: relay.url, nonce: link.nonce }) }, { reason: SCREEN_WHY });
      expect(await answerYes(ann, card.peerAddr, await screenCode(view.pubKey, link.nonce), async () => (await botSaid(ann)).slice(seen))).toBe(true);
      const grant = await until(async () => view.received.find((m) => m.payload?.subtype === CONNECTION_GRANT_SUBTYPE)?.payload ?? null, { timeout: 30_000, step: 500 });
      expect(grant, `no grant reached the screen — the view heard: ${heard(view)}; the box's walk log:\n${walkWhy()}\n— its output:\n${out.slice(-1500)}`).toBeTruthy();
      const accepted = acceptConnectionGrant(grant, { nonce: link.nonce, viewPubKey: view.pubKey });
      expect(accepted.ok).toBe(true);
      const tokenFor = (skill) => accepted.tokens.find((tk) => tk.skill === skill);

      // acting, over the wire, as the person — with args the op does not declare, which are dropped
      const call = (node, skill, args, token = tokenFor(skill)) => node.agent.sa.peer.invoke(link.botAddress, skill, [DataPart(args)], { token });
      const added = await call(view, 'lists.addToList', { list: 'Boodschappen', text: 'over-de-draad', circleId: 'pair-x', actor: 'someone-else' });
      expect(JSON.stringify(added), `the screen's add came back: ${JSON.stringify(added)}`).toContain('"ok":true');
      const read = await call(view, 'lists.listEntries', { list: 'Boodschappen' });
      expect(JSON.stringify(read)).toContain('over-de-draad');

      // another key presenting the same token: refused at the token check (its subject is the screen)
      await expect(call(thief, 'lists.addToList', { list: 'Boodschappen', text: 'gestolen' }, tokenFor('lists.addToList'))).rejects.toThrow();
      // an op the token does not name, with another op's token: refused
      await expect(call(view, 'lists.removeList', { list: 'Reparaties' }, tokenFor('lists.listEntries'))).rejects.toThrow();

      // a household change reaches the connected screen as a nudge that names nothing
      await send('/add-to-list --list Boodschappen --text voor-de-nudge');
      const nudged = await until(async () => view.received.find((m) => m.payload?.subtype === 'screen-nudge')?.payload ?? null, { timeout: 30_000, step: 500 });
      expect(nudged, `no nudge reached the screen:\n${walkTail()}`).toEqual({ subtype: 'screen-nudge' });

      // what changes who is in waits for a yes in Ann's own chat: the screen's /rotate is held, asked, said yes to, done
      const asking = (await botSaid(ann)).length;
      const held = await call(view, 'assistant.assistant-rotate', {});
      expect(JSON.stringify(held), `the screen's rotate came back: ${JSON.stringify(held)}`).toContain('"pending":true');
      const question = await until(async () => (await botSaid(ann)).slice(asking).find((t) => /Scherm|Screen/.test(t)) ?? null, { timeout: 30_000, step: 500 });
      expect(question, `no question in Ann's chat:\n${out.slice(-1500)}`).toBeTruthy();
      // the inbox shows words, no buttons: the request's id is in them
      const id = /\/bevestig ja ([A-Z2-9]{4})/.exec(question)?.[1];
      expect(id, `no request id in the question: ${question}`).toBeTruthy();
      await send(`/bevestig ja ${id}`);
      const notice = await until(async () => view.received.find((m) => m.payload?.subtype === 'screen-step-up')?.payload ?? null, { timeout: 30_000, step: 500 });
      expect(notice, `the screen heard nothing:\n${walkTail()}`).toMatchObject({ outcome: 'done', op: 'assistant-rotate' });

      // the person drops the screen: its next call is refused
      const before = (await botSaid(ann)).length;
      await send('/schermen');
      const listed = await until(async () => (await botSaid(ann)).slice(before).find((t) => /\d\./.test(t)) ?? null, { timeout: 20_000, step: 500 });
      // this screen's row (the first test's is "laptop"; this one has the default label)
      const n = /^(\d+)\. scherm:/m.exec(listed)?.[1];
      expect(n, `this screen is not in the list:\n${listed}`).toBeTruthy();
      await send(`/schermen los ${n}`);
      await until(async () => ((await botSaid(ann)).slice(before).some((t) => /losgekoppeld|disconnected/i.test(t)) ? true : null), { timeout: 20_000, step: 500 });
      const after = await call(view, 'lists.addToList', { list: 'Boodschappen', text: 'na-los' }).then((r) => JSON.stringify(r), (e) => `refused: ${e?.message}`);
      expect(after.includes('"ok":true'), `a dropped screen still acted: ${after}`).toBe(false);
    } finally { await teardown(view, thief); }
  }, 180_000);

  it('the screen as the browser runs it: nothing sent before the tap; the code; the yes; acting; a later visit resumes', async () => {
    const card = cardFrom(out);
    const send = (text) => ann.contactThreadChannel.sendTurn({ peerAddr: card.peerAddr, threadId: card.peerAddr, text }).sent;
    const seen = (await botSaid(ann)).length;
    await send('/scherm link');   // Ann is the admin: the link on request
    const linkLine = await until(async () => (await botSaid(ann)).slice(seen).find((t) => t.includes('#scherm=')) ?? null, { timeout: 30_000, step: 500 });
    const link = /https?:\/\/\S+/.exec(linkLine)[0];

    // one browser's key, kept across visits (the vault the browser would keep)
    const vault = new VaultMemory();
    const agents = [];
    const makeAgent = async () => { const a = await createSecureAgent({ vault, transportMode: 'relay', warnOnInsecure: false }); agents.push(a); return a; };
    const storage = new Map();
    const store = { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) };
    try {
      const view = createScreenView({ link, makeAgent, storage: store });
      expect(view.link).toMatchObject({ ok: true, botAddress: card.peerAddr });
      expect(agents, 'opening the link makes no key and sends nothing').toHaveLength(0);
      const before = (await botSaid(ann)).length;
      const { code } = await view.connect({ label: 'browser' });
      expect(code).toMatch(/^[A-HJKMNP-Z2-9]{4}$/);
      // the person sees THE SAME code in their chat, and says yes
      expect(await answerYes(ann, card.peerAddr, code, async () => (await botSaid(ann)).slice(before))).toBe(true);
      await until(async () => (view.ops().length ? true : null), { timeout: 30_000, step: 300 });
      await view.granted();
      expect(view.ops()).toContain('lists.addToList');
      const added = await view.call('lists.addToList', { list: 'Boodschappen', text: 'vanuit-het-scherm' });
      expect(added, JSON.stringify(added)).toMatchObject({ ok: true });

      // a later visit: the same browser's key and the kept grant — acting again without pairing
      const again = createScreenView({ link: `https://basis.example/app/${screenAddressFor(card.peerAddr)}`, makeAgent, storage: store });
      expect(await again.resume()).toBe(true);
      expect(JSON.stringify(await again.call('lists.listEntries', { list: 'Boodschappen' }))).toContain('vanuit-het-scherm');
    } finally { for (const a of agents) await a.stop?.().catch(() => {}); }
  }, 180_000);

  it('the paste route: the admin\'s /scherm sends the start address; the screen makes its own code; pasted, picked, acting', async () => {
    const card = cardFrom(out);
    const send = (text) => ann.contactThreadChannel.sendTurn({ peerAddr: card.peerAddr, threadId: card.peerAddr, text }).sent;
    const seen = (await botSaid(ann)).length;
    await send('/scherm');   // Ann is the admin: the paste route by default
    const line = await until(async () => (await botSaid(ann)).slice(seen).find((t) => t.includes('#scherm-nieuw=')) ?? null, { timeout: 30_000, step: 500 });
    expect(line, 'the admin got the start address').toBeTruthy();
    expect(line).not.toContain('#scherm=');
    const start = /https?:\/\/\S+/.exec(line)[0];
    const vault = new VaultMemory();
    const agents = [];
    const makeAgent = async () => { const a = await createSecureAgent({ vault, transportMode: 'relay', warnOnInsecure: false }); agents.push(a); return a; };
    const m = new Map();
    try {
      const view = createScreenView({ link: start, makeAgent, storage: { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) } });
      expect(view.link).toMatchObject({ ok: true, pasteMode: true, botAddress: card.peerAddr });
      const { code, offer } = await view.connect({ label: 'paste' });
      expect(offer).toMatch(/^onderling-connect:\/\//);
      const before = (await botSaid(ann)).length;
      await send(`/koppel-scherm ${offer}`);
      expect(await answerYes(ann, card.peerAddr, code, async () => (await botSaid(ann)).slice(before))).toBe(true);
      await view.granted({ timeoutMs: 30_000 });
      const added = await view.call('lists.addToList', { list: 'Boodschappen', text: 'geplakt' });
      expect(added, JSON.stringify(added)).toMatchObject({ ok: true });
    } finally { for (const a of agents) await a.stop?.().catch(() => {}); }
  }, 180_000);
});