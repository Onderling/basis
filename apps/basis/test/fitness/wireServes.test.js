/**
 * WHO THIS DEVICE ANSWERS, DECLARED. A row that answers the one who sent it (a history, a key, a chain, a join) says who
 * may be answered (`serves` on the wire register), from a closed list without "anyone", and the home agrees with it: a
 * circle's history to its members, an own lane to the person's own devices. That a stranger asking on every such row
 * gets nothing back is held by test/strangerIsServedNothing.test.js, which reads the same rows.
 *
 * Twice in December 2026 something was handed out without asking who is a member (a circle's history at a person
 * address; a stranger put on a roster by an address announcement), each found by chance. This is where the next
 * answering row is asked the question the day it is written.
 */
import { describe, it, expect } from 'vitest';
import { WIRE, WIRE_SERVES } from '../../src/v2/wireRegister.js';

const rows = Object.entries(WIRE);
const asks = ([name]) => name.endsWith('-request');

describe('the wire register declares who each answering row serves', () => {
  it('every request row names who it serves, from the closed list', () => {
    const bad = rows.filter(asks).filter(([, r]) => !WIRE_SERVES.includes(r.serves));
    expect(bad.map(([k, r]) => `${k}: serves=${r.serves}`)).toEqual([]);
  });

  it('nothing serves anyone: the list has no such value', () => {
    expect(WIRE_SERVES).not.toContain('anyone');
  });

  it('the home and who it serves agree: a circle\'s history to members, an own lane to own devices, direct never either', () => {
    const wrong = rows.filter(([, r]) => r.serves && ((r.home === 'circle' && r.serves !== 'member')
      || (r.home === 'own' && r.serves !== 'own')
      || (r.home === 'direct' && ['member', 'own'].includes(r.serves))));
    expect(wrong.map(([k, r]) => `${k}: ${r.home}/${r.serves}`)).toEqual([]);
  });

  it('only a row that answers declares it (a request; a reply or a broadcast serves nobody)', () => {
    expect(rows.filter(([name, r]) => 'serves' in r && !asks([name])).map(([k]) => k)).toEqual([]);
  });
});
