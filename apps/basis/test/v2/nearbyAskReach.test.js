// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * AN ASK THAT DID NOT REACH EVERYONE SAYS WHO WAS LEFT OUT, AND WHY. A walk on two phones read "Asked 1 of 2 nearby":
 * true, and no help — the asker could not tell who was missed or whether waiting would fix it. The room's fan knows
 * each peer's outcome; it now hands back who was not reached (`left`, with why: no connection, or held until they
 * answer), and the screen words the notice once for both shells (`askRoom(...).notice`).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createAskChannel } from '../../src/v2/nearbyAskChannel.js';
import { askReachNotice } from '../../src/v2/nearbyScreen.js';
import en from '../../src/locales/circle.en.json' with { type: 'json' };
import nl from '../../src/locales/circle.nl.json' with { type: 'json' };

const read = (p) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf8');

describe('who an ask did not reach', () => {
  it('the fan names each peer it did not reach, and why', async () => {
    const ch = createAskChannel({
      listPeers: () => [{ pubKey: 'room-b' }, { pubKey: 'room-c' }, { pubKey: 'room-d' }],
      sendTo: async (addr) => {
        if (addr === 'room-c') throw new Error('no route');
        return addr === 'room-d' ? { held: true } : { delivered: true };
      },
    });
    const r = await ch.broadcastKind('nearby-chat', { text: 'hoi' });
    expect(r).toMatchObject({ peers: 3, reached: 1 });
    expect(r.left).toEqual([{ address: 'room-c', why: 'failed' }, { address: 'room-d', why: 'held' }]);
  });

  it('the notice names them by the room\'s names, with why; everyone reached keeps the plain line', () => {
    const who = (a) => ({ 'room-c': 'Kees', 'room-d': 'Mia' }[a] ?? a);
    expect(askReachNotice({ sent: 3, peers: 3, left: [] }, who)).toEqual({ key: 'ask_sent', vars: { sent: 3, peers: 3 } });
    const n = askReachNotice({ sent: 2, peers: 3, left: [{ address: 'room-c', why: 'failed' }, { address: 'room-d', why: 'held' }] }, who, (k, v) => `${k}:${v.name}`);
    expect(n.key).toBe('ask_sent_left');
    expect(n.vars).toMatchObject({ sent: 2, peers: 3 });
    expect(n.vars.who).toBe('circle.nearbyScreen.left_failed:Kees, circle.nearbyScreen.left_held:Mia');
    for (const k of ['ask_sent_left', 'left_failed', 'left_held']) {
      expect(en.nearbyScreen[k]?.text, `en ${k}`).toBeTruthy();
      expect(nl.nearbyScreen[k]?.text, `nl ${k}`).toBeTruthy();
    }
  });

  it('both shells paint the screen\'s notice, and word none of their own', () => {
    const web = read('../../web/v2/circleApp.js');
    const mobile = read('../../../basis-mobile/src/screens/v2/CircleLauncherScreen.js');
    for (const src of [web, mobile]) expect(src.includes("key: 'ask_sent'")).toBe(false);
  });
});
