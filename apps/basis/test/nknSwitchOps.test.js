/**
 * THE NKN SWITCHES THROUGH THE WAIST (decision 2026-12-03, "NKN per persona"): a screen flips a switch with
 * `household.setNknChoice` and reads them with `household.getNknChoices`; the persona's NKN client follows the flip at once,
 * and with no connection point and NKN off the view says nobody can reach the person.
 */
import { describe, it, expect } from 'vitest';
import { createRealHouseholdAgent } from '../src/web/realAgent.js';
import { makeNknChoiceStore } from '../src/v2/nknSwitch.js';
import { contactNknState } from '../src/v2/contactNkn.js';

// a client that connects at once and sends nowhere (as realAgent.test.js's)
function makeFakeNkn({ address = 'app.fake.test' } = {}) {
  const instance = {
    addr: address, sends: [],
    handlers: { connect: [], message: [], error: [] },
    on(event, cb) { (this.handlers[event] ??= []).push(cb); },
    async send(to, payload) { this.sends.push({ to, payload }); },
    close() {},
  };
  return { Client: function () { queueMicrotask(() => { for (const cb of instance.handlers.connect) cb(); }); return instance; } };
}

const memStore = () => { const m = new Map(); return makeNknChoiceStore({ getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); } }); };

describe('the NKN switches, through the household ops', () => {
  it('off at first: nobody can reach the person; a contact switched on for an hour opens the client at once', async () => {
    const lib = makeFakeNkn({ address: 'app.fake.switch' });
    let made = 0;
    const counted = { Client: function (o) { made += 1; return lib.Client.call(this, o); } };
    const a = await createRealHouseholdAgent({ nknChoices: memStore() });
    await a.connectPeerTransport({ nknLib: counted });
    // anna is in the book: her card, scanned
    const anna = await createRealHouseholdAgent({ nknChoices: memStore() });
    const added = await a.callSkill('pinboard', 'addContactFromQr', { payload: (await anna.callSkill('pinboard', 'getContactShareQr', {}))?.payload });
    const annaKey = added?.contact?.webid;
    expect(annaKey, JSON.stringify(added)).toBeTruthy();
    const before = await a.callSkill('household', 'getNknChoices', {});
    expect(before).toMatchObject({ known: true, nobodyCanReach: true, verdict: { on: false } });
    // the thread's state from the book row as the agent lists it: anna has no connection point, so NKN only, and asked
    const rows = (await a.callSkill('pinboard', 'listContacts', {}))?.contacts ?? [];
    const row = rows.find((c) => c.webid === annaKey);
    expect(contactNknState({ row, contactId: annaKey, view: before }), JSON.stringify(row)).toMatchObject({ nknOnly: true, ask: true });
    expect(made).toBe(0);

    const r = await a.callSkill('household', 'setNknChoice', { scope: 'contact', contactId: annaKey, period: 'hour' });
    expect(r?.ok, JSON.stringify(r)).toBe(true);
    expect(r.contacts[annaKey]).toMatchObject({ on: true, period: 'hour', ended: false });
    expect(r.nobodyCanReach).toBe(false);
    // the client follows the flip on its own (the tap never waits for it), not at the next look
    for (let i = 0; i < 50 && made < 1; i += 1) await new Promise((r) => { setTimeout(r, 20); });
    expect(made, 'the client follows the flip, not the next look').toBe(1);

    const off = await a.callSkill('household', 'setNknChoice', { scope: 'contact', contactId: annaKey, period: 'off' });
    expect(off.verdict.on).toBe(false);
    expect(off.contacts[annaKey]).toBeUndefined();
  });

  // a tap never waits for an NKN start: the view comes from the stored choices, the client follows on its own
  it('a flip answers at once even when the NKN client never connects', async () => {
    const never = { Client: function () { return { addr: 'app.fake.never', on() {}, async send() {}, close() {} }; } };
    const a = await createRealHouseholdAgent({ nknChoices: memStore() });
    await a.connectPeerTransport({ nknLib: never }).catch(() => {});
    const late = new Promise((r) => { setTimeout(() => r('waited'), 1500); });
    const r = await Promise.race([a.callSkill('household', 'setNknChoice', { scope: 'persona', period: 'always' }), late]);
    expect(r, 'the tap waited for the NKN start').not.toBe('waited');
    expect(r.persona).toMatchObject({ on: true, period: 'always' });
  });

  it('a contact or persona this device does not hold is refused', async () => {
    const a = await createRealHouseholdAgent({ nknChoices: memStore() });
    expect((await a.callSkill('household', 'setNknChoice', { scope: 'contact', contactId: 'someone-not-in-the-book', period: 'day' }))?.error).toBe('not-a-contact-here');
    expect((await a.callSkill('household', 'setNknChoice', { scope: 'persona', period: 'always', persona: 'not-held' }))?.error).toBe('persona-not-held-here');
    expect((await a.callSkill('household', 'getNknChoices', { persona: 'not-held' }))?.error).toBe('persona-not-held-here');
  });

  it('a device whose shell hands no choices (the box) says plainly it runs no NKN', async () => {
    const a = await createRealHouseholdAgent({});
    expect(await a.callSkill('household', 'getNknChoices', {})).toMatchObject({ known: false, runsNkn: false, line: expect.any(String) });
    expect(await a.callSkill('household', 'setNknChoice', { scope: 'persona', period: 'always' })).toMatchObject({ ok: false, error: 'runs-no-nkn' });
  });

  it('the persona itself is always or off; a contact needs its id', async () => {
    const a = await createRealHouseholdAgent({ nknChoices: memStore() });
    expect((await a.callSkill('household', 'setNknChoice', { scope: 'persona', period: 'hour' }))?.error).toBe('persona-is-always-or-off');
    expect((await a.callSkill('household', 'setNknChoice', { scope: 'contact', period: 'day' }))?.error).toBe('contact-needed');
    const on = await a.callSkill('household', 'setNknChoice', { scope: 'persona', period: 'always' });
    expect(on.persona).toMatchObject({ on: true, period: 'always' });
    const own = await a.callSkill('household', 'setNknChoice', { scope: 'ownDevices', period: 'week' });
    expect(own.ownDevices).toMatchObject({ on: true, period: 'week' });
  });
});
