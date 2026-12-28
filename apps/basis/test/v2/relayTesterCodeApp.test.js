/**
 * A relay's tester code on the app side: it rides an invite link only beside its relay; a link's code is kept for that
 * relay through the one op; a relay's refusal is said on the Connection line (both shells paint `relaySavedLine`) and
 * names the reason, never the code; the reasons the words cover are the ones the transport and the relay give.
 */
import { describe, it, expect } from 'vitest';
import { inviteDeepLink, parseInviteDeepLink, linkRelayCode, keepRelayCode, withoutRelayCode, RELAY_CODE_PARAM } from '../../src/v2/inviteDeepLink.js';
import { relaySavedLine, ADMISSION_REFUSAL_WORDS } from '../../src/v2/relayPref.js';
import { createRelayCodes, relayRefusalSince, saveRelayWithCode, RELAY_CODES_VAULT_KEY } from '../../src/v2/relayCodes.js';
import { ADMISSION_REFUSALS as TRANSPORT_REFUSALS } from '@onderling/transports';
import { ADMISSION_REFUSALS as RELAY_REFUSALS } from '@onderling/relay';
import en from '../../src/locales/circle.en.json' with { type: 'json' };
import nl from '../../src/locales/circle.nl.json' with { type: 'json' };

const LOC = { origin: 'https://onderling.org', pathname: '/basis/index.html' };
const RELAY = 'wss://relay.test';
const CODE = 'alpha-testers-2026';

describe('the tester code in an invite link', () => {
  it('rides beside its relay and is read back', () => {
    const link = inviteDeepLink(LOC, 'onderling-invite://x', RELAY, CODE);
    expect(parseInviteDeepLink(link)).toEqual({ inviteUri: 'onderling-invite://x', relayUrl: RELAY, relayCode: CODE });
  });
  it('is never written without a relay, and never read without one', () => {
    expect(inviteDeepLink(LOC, 'onderling-invite://x', null, CODE)).not.toContain('relaycode=');
    expect(linkRelayCode(`https://onderling.org/basis/?join=a#relaycode=${CODE}`)).toEqual({ relayUrl: null, relayCode: null });
    expect(linkRelayCode(`https://onderling.org/basis/?join=a&relay=nonsense#relaycode=${CODE}`).relayCode).toBe(null);
  });
  it('rides as `#relaycode` in the fragment, never in the query and never as `code` (the sign-in callback\'s), and leaves the address bar once read', () => {
    expect(RELAY_CODE_PARAM).not.toBe('code');
    const link = inviteDeepLink(LOC, 'onderling-invite://x', RELAY, CODE);
    expect(new URL(link).searchParams.get('code')).toBe(null);
    // in the FRAGMENT: never sent with the page request or a Referer, so no server log holds it
    expect(new URL(link).search).not.toContain(CODE);
    expect(new URL(link).hash).toContain(`relaycode=${CODE}`);
    const shown = withoutRelayCode(`${link}&t=1`);
    expect(shown).not.toContain(CODE);
    expect(shown).toContain('join=');
    expect(shown).toContain('#t=1');
    expect(withoutRelayCode('https://onderling.org/basis/?join=a')).toBe(null);
  });
  it('a link\'s code is kept for its relay through set-relay-code, before anything dials', async () => {
    const calls = [];
    const ok = await keepRelayCode(async (app, op, args) => { calls.push([app, op, args]); return { ok: true }; }, { relayUrl: RELAY, relayCode: CODE });
    expect(ok).toBe(true);
    expect(calls).toEqual([['basis', 'set-relay-code', { url: RELAY, code: CODE }]]);
    expect(await keepRelayCode(async () => { throw new Error('not here'); }, { relayUrl: RELAY, relayCode: null })).toBe(false);
  });
});

describe('the store: one code per relay address, in the vault', () => {
  it('kept per address, survives a reload, cleared by a blank code', async () => {
    const box = new Map();
    const vault = { get: async (k) => box.get(k) ?? null, set: async (k, v) => { box.set(k, v); } };
    const a = createRelayCodes({ vault });
    expect(await a.set(RELAY, ` ${CODE} `)).toBe(true);
    expect(a.codeFor(RELAY)).toBe(CODE);
    expect(a.codeFor('wss://other.relay.test')).toBe(null);
    const b = createRelayCodes({ vault });
    await b.load();
    expect(b.has(RELAY)).toBe(true);
    expect(await b.set(RELAY, '')).toBe(false);
    expect(JSON.parse(box.get(RELAY_CODES_VAULT_KEY))).toEqual({});
  });
});

describe('a relay that refused: said, by its reason', () => {
  it('the Connection line names the reason before "not reached", and never the code', () => {
    for (const reason of ADMISSION_REFUSAL_WORDS) {
      const line = relaySavedLine({ ok: true, effective: RELAY, reached: false, refused: reason });
      expect(line.key).toBe(`circle.mydata.relay_refused_${reason}`);
      expect(JSON.stringify(line)).not.toContain(CODE);
    }
    expect(relaySavedLine({ ok: true, effective: RELAY, reached: false }).key).toBe('circle.mydata.relay_not_reached');
  });
  it('the words exist in en and nl for every reason the transport and the relay give', () => {
    expect([...ADMISSION_REFUSAL_WORDS].sort()).toEqual([...TRANSPORT_REFUSALS].sort());
    expect([...ADMISSION_REFUSAL_WORDS].sort()).toEqual(Object.values(RELAY_REFUSALS).sort());
    for (const reason of ADMISSION_REFUSAL_WORDS) {
      expect(en.mydata?.[`relay_refused_${reason}`]?.text ?? en.circle?.mydata?.[`relay_refused_${reason}`]?.text).toBeTruthy();
      expect(nl.mydata?.[`relay_refused_${reason}`]?.text ?? nl.circle?.mydata?.[`relay_refused_${reason}`]?.text).toBeTruthy();
    }
  });
  it('only a refusal of THIS relay, from this connect on', () => {
    const agent = { relayAdmissionRefusal: () => ({ relayUrl: RELAY, reason: 'BAD_CODE', at: 100 }) };
    expect(relayRefusalSince(agent, RELAY, 50)).toBe('BAD_CODE');
    expect(relayRefusalSince(agent, RELAY, 200)).toBe(null);
    expect(relayRefusalSince(agent, 'wss://other.relay.test', 0)).toBe(null);
  });
});

describe('the Connection field\'s save, both shells', () => {
  it('keeps the code typed beside the address before the setting dials it; a blank code or no address keeps none', async () => {
    const seen = [];
    const callSkill = async (app, op, args) => { seen.push(['keep', args]); return { ok: true }; };
    const apply = async (url) => { seen.push(['apply', url]); return { ok: true, effective: url }; };
    expect(await saveRelayWithCode({ callSkill, apply, url: ` ${RELAY} `, code: ` ${CODE} ` })).toEqual({ ok: true, effective: RELAY });
    expect(seen).toEqual([['keep', { url: RELAY, code: CODE }], ['apply', RELAY]]);
    seen.length = 0;
    await saveRelayWithCode({ callSkill, apply, url: RELAY, code: '' });
    await saveRelayWithCode({ callSkill, apply, url: '', code: CODE });
    expect(seen).toEqual([['apply', RELAY], ['apply', '']]);
  });
});

describe('the follow-ups: an old link, a host that keeps no code', () => {
  it('a link written with the code in its query (before the fragment) leaves the address bar too', () => {
    const shown = withoutRelayCode(`https://onderling.org/basis/?join=a&relay=${encodeURIComponent(RELAY)}&relaycode=${CODE}#t=1`);
    expect(shown).not.toContain(CODE);
    expect(shown).toContain('join=a');
    expect(shown).toContain('#t=1');
  });
  it('a save whose host kept no typed code says so, in en and nl', () => {
    const line = relaySavedLine({ ok: true, effective: RELAY, reload: true, codeNotKept: true });
    expect(line).toEqual({ key: 'circle.mydata.relay_code_not_kept', vars: { url: RELAY } });
    expect(en.mydata?.relay_code_not_kept?.text).toBeTruthy();
    expect(nl.mydata?.relay_code_not_kept?.text).toBeTruthy();
    expect(relaySavedLine({ ok: true, effective: RELAY, reload: true }).key).toBe('circle.mydata.relay_saved_reload');
  });
});
