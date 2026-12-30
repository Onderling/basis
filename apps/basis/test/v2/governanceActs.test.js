// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * EVERY GOVERNANCE ACT A PERSON TAKES IS SAID IN ITS OWN WORDS, AND THE FAN IT SETS OFF SAYS NOTHING. A walk on the
 * phone found "Send proposal" closing the settings screen without a word; the relay walk then showed why a line of its
 * own was not enough: the governance fan (pinboard `broadcastCircleGovernance`) passed the waist as a newer act and
 * painted its generic "Done." over it. The fan is carrying (`actState: 'none'`, as the key fan); the governance handle
 * tells the strip each act (`trackGovernanceActs`), and each act has words. A new act on the handle without words is red.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { pinboardManifest } from '../../../pinboard/manifest.js';
import { createActState, actStateLine, isActOp } from '../../src/v2/actState.js';
import { GOVERNANCE_ACTS, GOVERNANCE_NOT_ACTS, GOVERNANCE_ACT_KEYS, trackGovernanceActs, governanceActFact } from '../../src/v2/governanceActs.js';
import { proposePolicyChange } from '../../src/v2/governanceAppWiring.js';
import { replyLine } from '../../src/v2/replyLine.js';
import en from '../../src/locales/circle.en.json' with { type: 'json' };
import nl from '../../src/locales/circle.nl.json' with { type: 'json' };

const read = (p) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf8');
const lookup = (bundle, key) => key.split('.').slice(1).reduce((o, k) => o?.[k], bundle)?.text;
const tEn = (key, vars = {}) => (lookup(en, key) ?? key).replace(/{{(\w+)}}/g, (_, v) => String(vars[v] ?? ''));

/** The keys of the LAST object literal a function returns in a source file (`return { a, b: …, ...c }`). */
const returnedKeys = (src, fnName) => {
  const at = src.indexOf(`function ${fnName}`);
  const next = src.indexOf('\nexport ', at + 1);
  const body = src.slice(at, next < 0 ? undefined : next);   // this function only
  const start = body.lastIndexOf('return ') ;
  const open = body.indexOf('{', start);
  // the top-level entries of that object literal, split at depth 0 only
  const keys = []; let depth = 0; let cur = '';
  for (let i = open + 1; i < body.length; i += 1) {
    const c = body[i];
    if ('({['.includes(c)) depth += 1;
    if (')}]'.includes(c)) { if (depth === 0) { keys.push(cur); break; } depth -= 1; }
    if (c === ',' && depth === 0) { keys.push(cur); cur = ''; } else cur += c;
  }
  return keys.map((s) => s.trim()).filter(Boolean).filter((s) => !s.startsWith('...')).map((s) => s.split(/[:(\s]/)[0]);
};

describe('the governance fan is carrying, never the person\'s act', () => {
  it('pinboard broadcastCircleGovernance declares actState none, so the strip never paints it', () => {
    const op = pinboardManifest.operations.find((o) => o.id === 'broadcastCircleGovernance');
    expect(op?.surfaces?.actState).toBe('none');
    expect(isActOp({ pinboard: pinboardManifest }, 'pinboard', 'broadcastCircleGovernance')).toBe(false);
  });

  it('the report fan is no act either: no manifest declares it, and an op the manifests do not know paints nothing', () => {
    expect(pinboardManifest.operations.some((o) => o.id === 'broadcastCircleReport')).toBe(false);
    expect(isActOp({ pinboard: pinboardManifest }, 'pinboard', 'broadcastCircleReport')).toBe(false);
  });
});

describe('every act the governance handle offers is told, in words', () => {
  it('each method of the handle is an act with an id, or named as not one (a new method without words is red)', () => {
    const host = returnedKeys(read('../../src/v2/governanceHost.js'), 'makeCircleGovernance');
    const reports = returnedKeys(read('../../src/v2/reportHost.js'), 'makeCircleReports').map((k) => `reports.${k}`);
    const wiring = returnedKeys(read('../../src/v2/governanceAppWiring.js'), 'bindCircleGovernance').filter((k) => k !== 'reports' && k !== 'rail');
    const told = new Set([...Object.keys(GOVERNANCE_ACTS), ...GOVERNANCE_NOT_ACTS]);
    for (const m of [...host, ...reports, ...wiring]) expect(told.has(m), `${m}: an act (GOVERNANCE_ACTS) or not one (GOVERNANCE_NOT_ACTS)`).toBe(true);
  });

  it('every act has its reply family, and every key it can answer has words in both languages', () => {
    for (const id of Object.values(GOVERNANCE_ACTS)) {
      expect(replyLine({ ok: true, status: 'pending' }, { opId: id, args: {}, t: tEn }), id).toBeTruthy();
    }
    for (const key of GOVERNANCE_ACT_KEYS) {
      expect(lookup(en, key), `en ${key}`).toBeTruthy();
      expect(lookup(nl, key), `nl ${key}`).toBeTruthy();
    }
  });

  it('the strip says what a settings proposal changes, and that it waits for the votes', () => {
    const line = actStateLine({ state: 'done', appOrigin: 'basis', opId: GOVERNANCE_ACTS.propose,
      args: { action: 'changePolicy', subject: { features: { lists: true } } }, result: { ok: true, status: 'pending' } }, { t: tEn });
    expect(line.text).toBe(tEn('circle.settings.proposal_sent', { what: tEn('circle.settings.change_on', { what: tEn('circle.settings.feat.lists') }) }));
    expect(line.text).not.toBe(tEn('circle.act.done'));
  });

  it('a vote says where the decision stands', () => {
    expect(governanceActFact(GOVERNANCE_ACTS.vote, { ok: true, status: 'approved' })?.key).toBe('circle.governance.act.vote_approved');
    expect(governanceActFact(GOVERNANCE_ACTS.vote, { ok: true, status: 'pending' })?.key).toBe('circle.governance.act.vote_pending');
  });
});

describe('the handle tells the strip; the fan inside it does not take over', () => {
  it('a tracked propose paints its own line, and a fan the act sets off (declared none) leaves it', async () => {
    const actState = createActState({ setTimer: () => 0, clearTimer: () => {} });
    actState.noteInteraction();
    const handle = trackGovernanceActs({ propose: async () => ({ ok: true, status: 'pending', proposalId: 'p1' }), reports: { file: async () => ({ ok: true }) } }, actState);
    const r = await proposePolicyChange(handle, { circleId: 'c1', patch: { features: { lists: true } }, asMember: true });
    expect(r).toMatchObject({ ok: true, proposalId: 'p1' });
    expect(actState.current).toMatchObject({ opId: GOVERNANCE_ACTS.propose, state: 'done' });
    expect(actStateLine(actState.current, { t: tEn }).text).toContain(tEn('circle.settings.change_on', { what: tEn('circle.settings.feat.lists') }));
  });

  it('a refused proposal did not go out, and says so', async () => {
    const handle = { propose: async () => ({ ok: false, reason: 'not-allowed' }) };
    expect((await proposePolicyChange(handle, { circleId: 'c1', patch: { features: { lists: true } } })).ok).toBe(false);
    expect((await proposePolicyChange(null, { circleId: 'c1', patch: {} })).ok).toBe(false);
  });

  it('both shells hand their act state to the handle they bind', () => {
    const web = read('../../web/v2/circleApp.js');
    const mobile = read('../../../basis-mobile/src/screens/v2/CircleLauncherScreen.js');
    expect(/return bindCircleGovernance\(\{[\s\S]{0,400}\bactState\b/.test(web)).toBe(true);
    expect(/return bindCircleGovernance\(\{[\s\S]{0,400}actState: bundle\?\.actState/.test(mobile)).toBe(true);
  });
});
