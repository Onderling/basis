#!/usr/bin/env node
/**
 * lint-security-gates.mjs: THE DECLARED SECURITY GATES STILL POINT AT SOMETHING.
 *
 * `scripts/security-gates.mjs` lists each security gate with the text that is replaced to take it out and the journey
 * that must then go red; `prove-gates.mjs` does that every night. This is the part a pull request gets: each gate's
 * text stands EXACTLY ONCE in its file, its journey exists, and it names the tests that must fail. So a gate that is
 * moved, reworded or deleted is red in the PR that does it (update the entry, run the one gate), and the nightly run
 * never silently takes out nothing.
 *
 * Reads files only; the journeys are not run here.
 */
import { SECURITY_GATES } from './security-gates.mjs';
import { listProblems } from './prove-gates.mjs';

const problems = listProblems(SECURITY_GATES);
if (problems.length) {
  console.error(`lint-security-gates: ${problems.length} problem(s) in scripts/security-gates.mjs\n`);
  for (const p of problems) console.error(`  ✗ ${p}`);
  process.exit(1);
}
console.log(`lint-security-gates: ${SECURITY_GATES.length} gates, each stands once in its file and names its journey`);
