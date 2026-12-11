// @reads-source
/**
 * A NEW LANE CANNOT LAND WITHOUT A HOSTILE SENDER WALKING IT. Each existing circle lane got a journey where a removed
 * member writes on it and a co-member's device must refuse (2026-12-06); nothing made the NEXT lane get one. The wire
 * register is the one list of circle messages; this is red when it holds a circle message
 * that the hostile writes (test/support/hostileCircleWrites.js) do not list, and when the journey stops walking
 * that list. Two attackers walk it: a removed member, and the revoked device of someone who still is one. The journeys run over a real relay in the suite; this check is the fast half.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { WIRE } from '../../src/v2/wireRegister.js';
import { HOSTILE_CIRCLE_WRITES, circleWritesAMemberMaySend, hostileWriteGaps } from '../support/hostileCircleWrites.js';

// the two attackers a member's device must refuse on every message: a member who was removed, and a member's revoked device
const JOURNEYS = ['removedMemberRefusedEverywhere', 'revokedDeviceRefusedEverywhere'];
const sourceOf = (name) => readFileSync(fileURLToPath(new URL(`../v2/${name}.relay.test.js`, import.meta.url)), 'utf8');

describe('every write a circle member may send has a hostile journey', () => {
  it('each circle message has a hostile write, and no entry is for a message that is gone', () => {
    expect(hostileWriteGaps(circleWritesAMemberMaySend(), HOSTILE_CIRCLE_WRITES)).toEqual({ unwalked: [], stale: [] });
    for (const [name, w] of Object.entries(HOSTILE_CIRCLE_WRITES)) {
      expect(typeof w.send, `${name}: no send`).toBe('function');
      expect(typeof w.isOurs, `${name}: nothing tells its payload at the receiver`).toBe('function');
    }
  });

  it('the check is red for a lane taken out of the list, and for a new message in the register', () => {
    const { 'circle-key-statement': _gone, ...without } = HOSTILE_CIRCLE_WRITES;
    expect(hostileWriteGaps(circleWritesAMemberMaySend(), without).unwalked).toEqual(['circle-key-statement']);
    const grown = { ...WIRE, 'circle-votes-broadcast': { home: 'circle' } };
    expect(hostileWriteGaps(circleWritesAMemberMaySend(grown), HOSTILE_CIRCLE_WRITES).unwalked).toEqual(['circle-votes-broadcast']);
  });

  it('nothing is left out by its name: an ask and an offer are walked like a write', () => {
    const circle = Object.keys(WIRE).filter((name) => WIRE[name]?.home === 'circle');
    expect(circleWritesAMemberMaySend()).toEqual(circle);
    expect(circle.filter((n) => /-catchup-(request|offer)$/.test(n)).length).toBeGreaterThan(0);
  });

  it.each(JOURNEYS)('the journey %s walks that list, whole: none skipped', (name) => {
    const journey = sourceOf(name);
    expect(journey).toMatch(/import \{[^}]*HOSTILE_CIRCLE_WRITES[^}]*\} from '\.\.\/support\/hostileCircleWrites\.js'/);
    expect(journey).toMatch(/for \(const \[subtype, write\] of Object\.entries\(HOSTILE_CIRCLE_WRITES\)\)/);
    expect(journey, 'a skipped or lone step hides a lane').not.toMatch(/\b(it|describe)\.(skip|only|todo)\b/);
  });
});
