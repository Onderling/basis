/**
 * ONE HOLDER, ITS ASKERS APART. The household bot's question (a screen's request, answered by /bevestig in the private
 * chat) and a connected program's card (answered in the own "+") wait in one holder, keyed by (person, asker). An
 * answer looks only under the asker it names: a /bevestig never answers a program's card, a card never the bot's
 * question, and a program's request never replaces another asker's.
 */
import { describe, it, expect } from 'vitest';
import { createStepUp, STEP_UP_PRIVATE_CHAT } from '../src/v2/stepUp.js';

const PERSON = 'person-1';

function holder() {
  const asked = [];
  const told = [];
  let n = 0;
  const stepUp = createStepUp({
    ask: async (person, q, where) => { asked.push({ person, q, ...where }); return { ok: true }; },
    tell: async (viewPubKey, o) => { told.push({ viewPubKey, ...o }); },
    makeId: () => ['BOTQ', 'PRG1', 'PRG2', 'NEXT'][n++] ?? `X${n}`,
    setTimer: () => null,
  });
  return { stepUp, asked, told };
}

describe('the step-up holder keeps its askers apart', () => {
  it('a /bevestig in the bot chat never answers a program\'s card, nor the card the bot\'s question', async () => {
    const h = holder();
    await h.stepUp.hold(PERSON, { op: 'assistant-revoke', args: { who: 'bert' }, viewPubKey: 'SCREEN' }, 'bot question');
    await h.stepUp.hold(PERSON, { app: 'params', op: 'set-param', args: { key: 'x' }, viewPubKey: 'PROGRAM', asker: 'PROGRAM' }, 'card');
    expect(h.told, 'a program\'s request replaced the bot\'s question').toEqual([]);
    expect(h.asked.map((a) => a.asker)).toEqual([STEP_UP_PRIVATE_CHAT, 'PROGRAM']);

    // the bot chat names the program's id: nothing runs, the card still waits
    const cross = await h.stepUp.answer(PERSON, true, 'PRG1', { isPrivate: true });
    expect(cross).toEqual({ ok: false, reason: 'nothing-pending' });
    // the card names the bot's id: nothing runs, the question still waits
    const back = await h.stepUp.answer(PERSON, true, 'BOTQ', { isPrivate: true, asker: 'PROGRAM' });
    expect(back).toEqual({ ok: false, reason: 'nothing-pending' });

    const card = await h.stepUp.answer(PERSON, true, 'PRG1', { isPrivate: true, asker: 'PROGRAM' });
    expect(card).toMatchObject({ ok: true, req: { op: 'set-param', asker: 'PROGRAM' } });
    const bot = await h.stepUp.answer(PERSON, false, 'BOTQ', { isPrivate: true });
    expect(bot).toEqual({ ok: true, declined: true });
    expect(h.told).toEqual([expect.objectContaining({ viewPubKey: 'SCREEN', outcome: 'declined' })]);
  });

  it('a newer request of the same asker replaces its own, and only its own', async () => {
    const h = holder();
    await h.stepUp.hold(PERSON, { op: 'assistant-rotate', viewPubKey: 'SCREEN' }, 'bot question');
    await h.stepUp.hold(PERSON, { app: 'params', op: 'set-param', viewPubKey: 'PROGRAM', asker: 'PROGRAM' }, 'card 1');
    await h.stepUp.hold(PERSON, { app: 'params', op: 'set-param', viewPubKey: 'PROGRAM', asker: 'PROGRAM' }, 'card 2');
    expect(h.told).toEqual([expect.objectContaining({ viewPubKey: 'PROGRAM', outcome: 'replaced' })]);
    expect(await h.stepUp.answer(PERSON, true, 'PRG1', { isPrivate: true, asker: 'PROGRAM' })).toEqual({ ok: false, reason: 'replaced' });
    expect(await h.stepUp.answer(PERSON, true, 'BOTQ', { isPrivate: true })).toMatchObject({ ok: true, req: { op: 'assistant-rotate' } });
  });
});
