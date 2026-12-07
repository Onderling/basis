/**
 * Fitness — an op that acts on others cannot land without a journey in which someone without the authority tries it.
 *
 * Every op that appends a signed statement to a circle's lane says who a receiving device accepts it from
 * (`acceptedFrom`, the words in `ACCEPTED_FROM`). One that names anything but `member` needs more than membership in
 * some case: an admin, the row's maker, the person it is about. An op's own check stops a well-behaved app only, so
 * each of those has an entry in test/support/hostileOps.js, and the journey
 * (test/v2/memberWithoutAuthorityRefused.relay.test.js) walks that list: a member who lacks the authority signs the
 * statement, and an honest device shows what it showed before.
 *
 * Red here:
 *   - a statement on a circle's lane with no `acceptedFrom`, an empty one, or a word nobody defined;
 *   - one that needs more than membership with no entry in the list (a new such op lands with its hostile journey);
 *   - an entry for an op that is gone, or for one any member may sign (the removed member's walk covers those);
 *   - an entry without a hostile half, or with neither an allowed half nor a reason;
 *   - the journey not walking the list, or skipping a step.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ACCEPTED_FROM } from '@onderling/app-manifest';
import { allManifests } from '../../src/v2/manifestSources.js';
import { HOSTILE_OPS } from '../support/hostileOps.js';

/** Every op that appends a signed statement to a circle's lane: `{ op, acceptedFrom }`. */
function circleStatements() {
  const out = [];
  for (const m of allManifests()) {
    for (const op of m.operations ?? []) {
      if (!Array.isArray(op.appends) || op.appends.length === 0 || op.writes?.scope !== 'circle') continue;
      out.push({ op: op.id, acceptedFrom: op.acceptedFrom });
    }
  }
  return out;
}
const needsMoreThanMembership = (s) => Array.isArray(s.acceptedFrom) && s.acceptedFrom.some((w) => w !== 'member');

describe('an op that acts on others has a journey in which a member without the authority signs it', () => {
  const statements = circleStatements();
  const listed = HOSTILE_OPS.map((e) => e.op);

  it('there are statements to hold (the manifests are read)', () => {
    expect(statements.length).toBeGreaterThan(15);
    expect(statements.filter(needsMoreThanMembership).length).toBeGreaterThan(10);
  });

  it('every statement on a circle\'s lane says who it is accepted from, in the defined words', () => {
    const wrong = statements.filter((s) => !Array.isArray(s.acceptedFrom) || s.acceptedFrom.length === 0 || s.acceptedFrom.some((w) => !ACCEPTED_FROM.includes(w)));
    expect(wrong.map((s) => `${s.op}: acceptedFrom ${JSON.stringify(s.acceptedFrom)} (say who a receiving device accepts it from: ${ACCEPTED_FROM.join(' | ')})`)).toEqual([]);
  });

  it('every statement that needs more than membership is in the hostile list', () => {
    const missing = statements.filter(needsMoreThanMembership).map((s) => s.op).filter((op) => !listed.includes(op));
    expect(missing.map((op) => `${op}: add an entry to test/support/hostileOps.js (what a member without the authority signs, and the same by one who may)`)).toEqual([]);
  });

  it('every entry is for a statement that exists and needs more than membership, once', () => {
    const known = new Map(statements.map((s) => [s.op, s]));
    expect(listed.filter((op) => !known.has(op)).map((op) => `${op}: no such op on a circle's lane`)).toEqual([]);
    expect(listed.filter((op) => known.has(op) && !needsMoreThanMembership(known.get(op))).map((op) => `${op}: any member may sign it; it belongs to the removed member's walk`)).toEqual([]);
    expect(listed.filter((op, i) => listed.indexOf(op) !== i)).toEqual([]);
  });

  it('every entry has a hostile half, and an allowed half or the reason there is none', () => {
    for (const e of HOSTILE_OPS) {
      expect(typeof e.hostile, `${e.op}: no hostile half`).toBe('function');
      expect(typeof e.what === 'string' && e.what.length > 0, `${e.op}: say what the member does`).toBe(true);
      const allowed = typeof e.allowed === 'function';
      expect(allowed || (typeof e.why === 'string' && e.why.length > 20), `${e.op}: neither an allowed half nor a reason`).toBe(true);
    }
  });

  it('the journey walks the list, and skips nothing', () => {
    const journey = readFileSync(fileURLToPath(new URL('../v2/memberWithoutAuthorityRefused.relay.test.js', import.meta.url)), 'utf8');
    expect(journey).toMatch(/for \(const entry of HOSTILE_OPS\) \{\s*it\(/);
    expect(journey).toMatch(/for \(const entry of HOSTILE_OPS\.filter\(\(e\) => typeof e\.allowed === 'function'\)\) \{\s*it\(/);
    expect(journey, 'a skipped or only-run step leaves the rest unwalked').not.toMatch(/\b(it|describe)\.(skip|only|todo|skipIf|runIf)\b/);
  });
});
