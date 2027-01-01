/**
 * A TRACE OF ONE PERSON'S ADDRESS MOVE, PRINTED ONLY WHEN THE CASE FAILS. For a relay case that goes red in CI and
 * stays green on a local machine: the CI log holds every line of every node, but no line says WHICH node received an
 * announcement, whether it took the address, or what a member refused at its door. This collects one short line per
 * such event, named by node, and prints them (with the per-pair frame counts the relay saw) through `onTestFailed`:
 * nothing on green.
 *
 * What it taps, all from outside the product:
 *   - each watched node's router: every circle-address-announce about the person (the address, the proof's person-key
 *     version, the row's version before, and after the receive: recorded / shown on the row / kept out), every
 *     key-lane statement (who sent it, who wrote it, its version) and every membership statement about an address;
 *   - the console: the door's refusal lines ("refused a validly-signed envelope") and the membership fan's lines for
 *     an address, with the addresses named;
 *   - the relay (in-process only): per sender→receiver pair among the named addresses, how many frames and when.
 */
import { onTestFailed } from 'vitest';
import { memberProofVersion } from '@onderling/core';
import { KEY_STATEMENT_BROADCAST } from '../../src/v2/keyRail.js';

const MAX_LINES = 400;

/**
 * @param {object} a
 * @param {Record<string, string>} a.names  address → the name printed for it (the old and the next address, each member)
 * @param {string} a.person  the webid whose announcements are traced
 * @param {string} a.circleId
 * @param {{ tapFrames?: Function }} [a.relay]
 * @returns {{ note: (line: string) => void, watch: (name: string, node: object) => void, stop: () => void, lines: string[] }}
 */
export function traceAddressMove({ names, person, circleId, relay = null }) {
  const t0 = Date.now(); const lines = []; let cut = 0;
  const label = (a) => (a == null ? '-' : names[a] ?? `${String(a).slice(0, 8)}…`);
  const note = (line) => { if (lines.length < MAX_LINES) lines.push(`+${Date.now() - t0}ms ${line}`); else cut += 1; };
  // the console names addresses by their first 12 characters
  const short = Object.fromEntries(Object.entries(names).map(([a, n]) => [String(a).slice(0, 12), n]));
  const rename = (s) => s.replace(/([A-Za-z0-9_-]{12})…/g, (m, p) => (short[p] ? `${short[p]}` : m));
  const stops = [];

  const orig = { warn: console.warn, info: console.info };
  const copy = (level) => (...args) => {
    const s = String(args[0] ?? '');
    if (s.startsWith('[realAgent] refused a validly-signed') || (s.startsWith('[membership-fan] address') && !s.includes('sent 0/0'))
      || s.startsWith('[circle-address]') || s.startsWith('[ceremony]')) note(rename(s.replace(/ in [0-9a-f]{24}:/, ':')).slice(0, 220));
    return orig[level].apply(console, args);
  };
  console.warn = copy('warn'); console.info = copy('info');
  stops.push(() => { console.warn = orig.warn; console.info = orig.info; });

  if (typeof relay?.tapFrames === 'function') {
    const pairs = new Map();
    stops.push(relay.tapFrames((raw) => {
      let e; try { e = JSON.parse(String(raw))?.envelope; } catch { return; }
      if (!e || !(e._from in names) || !(e._to in names)) return;
      const k = `${label(e._from)}→${label(e._to)}`; const at = Date.now() - t0;
      const p = pairs.get(k) ?? { n: 0, first: at, last: at }; p.n += 1; p.last = at; pairs.set(k, p);
      if (p.n === 1) note(`relay: first frame ${k}`);
    }));
    stops.push(() => note(`relay pairs: ${[...pairs].map(([k, p]) => `${k} ${p.n}x (+${p.first}..${p.last}ms)`).join(' | ') || 'none'}`));
  }

  /** Tap one node's router (after the case's own wrapping, so what the case drops is seen too). */
  const watch = (name, node) => {
    const inner = node._routerRef.fn;
    const rowOfPerson = async () => ((await node.agent.callSkill('pinboard', 'listGroupMembers', { groupId: circleId }))?.members ?? []).find((m) => m.webid === person) ?? null;
    node._routerRef.fn = (env) => {
      const p = env?.payload; const from = label(env?.from);
      try {
        if (p?.subtype === 'circle-address-announce' && p.circleId === circleId) {
          const mine = (p.announcements ?? []).filter((x) => x?.memberWebid === person);
          if (mine.length) {
            const before = rowOfPerson().catch(() => null);
            const out = inner(env);
            Promise.all([before, Promise.resolve(out).catch((err) => ({ threw: err?.message ?? String(err) }))]).then(async ([row, r]) => {
              const after = await rowOfPerson().catch(() => null);
              const shown = new Set([after?.circleAddress, ...(after?.circleAddresses ?? [])].filter(Boolean));
              for (const one of mine) {
                note(`${name} announce from ${from}: ${label(one.circleAddress)} proof v${memberProofVersion(one.memberProof) ?? '-'} row v${row?.personKey?.version ?? '-'}→v${after?.personKey?.version ?? '-'}`
                  + ` → ${shown.has(one.circleAddress) ? 'SHOWN' : 'not shown'} (result ${JSON.stringify(r ?? null)})`);
              }
            }).catch(() => {});
            return out;
          }
        } else if (p?.subtype === KEY_STATEMENT_BROADCAST && p.circleId === circleId) {
          const b = p.event?.body;
          note(`${name} key statement from ${from}: written by ${label(b?.author)}, ${b?.kind ?? '?'} v${b?.payload?.event?.version ?? '?'}`);
        } else if (p?.circleId === circleId && /^address/.test(String(p?.event?.body?.kind ?? ''))) {
          const b = p.event.body;
          note(`${name} membership ${b.kind} from ${from}: written by ${label(b.author)}, about ${label(b.payload?.address ?? b.payload?.circleAddress)}`);
        }
      } catch { /* a trace never breaks a receive */ }
      return inner(env);
    };
    stops.push(() => { if (node._routerRef) node._routerRef.fn = inner; });
  };

  let stopped = false;
  const stop = () => { if (stopped) return; stopped = true; for (const s of stops.splice(0).reverse()) { try { s(); } catch { /* best effort */ } } };
  onTestFailed(() => {
    stop();
    const legend = Object.entries(names).map(([a, n]) => `${n}=${String(a).slice(0, 12)}`).join(' ');
    orig.info.call(console, `[address-trace] ${lines.length} line(s)${cut ? `, ${cut} cut` : ''}; ${legend}\n${lines.join('\n')}`);
  });
  return { note, watch, stop, lines };
}
