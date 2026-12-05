/**
 * WHAT SOMEONE ELSE'S MESSAGE MAY WRITE ON THIS DEVICE, DECLARED. Every wire subtype a shell keys in a handler map
 * (`inMap` on the wire register) says who it admits and which stores its handler writes, so a new entry cannot land
 * without saying both, and nothing admits just anyone: a first message from someone the person did not choose is a
 * request (the contact door), and every other entry names who may write (a known sender, a member, the person's own
 * device, the party an event or an ask of mine names). The doors themselves are held by blockedDirectDoors,
 * listedSubtypesRouted and strangerWrites; this pins the declaration they are read against.
 */
import { describe, it, expect } from 'vitest';
import { WIRE, WIRE_ADMITS, WIRE_STORES } from '../../src/v2/wireRegister.js';

const rows = Object.entries(WIRE);
const inMap = rows.filter(([, r]) => r.inMap);

describe('the wire register declares who each handled entry admits and what it writes', () => {
  it('every handled entry names one admission from the closed list, and its stores from the closed list', () => {
    const bad = inMap.filter(([, r]) => !WIRE_ADMITS.includes(r.admits)
      || !Array.isArray(r.writes) || r.writes.some((s) => !WIRE_STORES.includes(s)));
    expect(bad.map(([k, r]) => `${k}: admits=${r.admits} writes=${JSON.stringify(r.writes)}`)).toEqual([]);
  });

  it('only a handled entry declares them (an unhandled row has no handler to admit or write)', () => {
    expect(rows.filter(([, r]) => !r.inMap && ('admits' in r || 'writes' in r)).map(([k]) => k)).toEqual([]);
  });

  it('nothing admits anyone: the list has no such value', () => {
    expect(WIRE_ADMITS).not.toContain('anyone');
  });

  it('the home and the admission agree: own traffic from own devices, circle traffic from members, direct never either', () => {
    const wrong = inMap.filter(([, r]) => (r.home === 'own' && r.admits !== 'own')
      || (r.home === 'circle' && r.admits !== 'member')
      || (r.home === 'direct' && ['own', 'member'].includes(r.admits)));
    expect(wrong.map(([k, r]) => `${k}: ${r.home}/${r.admits}`)).toEqual([]);
  });

  it('only the contact door holds a stranger\'s turn, and it is the only entry that writes the request store', () => {
    const wrong = inMap.filter(([, r]) => (r.admits === 'door') !== r.writes.includes('requests'));
    expect(wrong.map(([k]) => k)).toEqual([]);
  });
});
