/**
 * THE RELAY FACT A PERSON IS SHOWN, KEPT CURRENT: whether this device is connected at one of its relays
 * (`connectedAtRelay` over `agent.relays.list()`), told to a shell now and whenever it changes.
 *
 * Why (the phone walk of 2026-12-29): both shells read the fact once per view change. After a cold start that read comes
 * before the relay socket opens (the boot does not wait for it, on purpose), so the persona button said "not connected"
 * while the relay was already up, until the person next moved to another tab. The agent says when the fact changes
 * (`relays.onChange`: a socket opened or closed, a relay added or dropped); this reads it again then, and says only a change.
 */
import { connectedAtRelay } from './mijWords.js';

function readConnected(agent) {
  try { return connectedAtRelay(agent?.relays?.list?.() ?? []); } catch { return false; }
}

/**
 * Tell `onChange(connected)` the fact now, and again each time it changes. No agent yet (the boot): not connected, and
 * the shell watches again once the agent is there.
 * @param {object|null} agent
 * @param {(connected: boolean) => void} onChange
 * @returns {() => void}  stop watching
 */
export function watchRelayConnected(agent, onChange) {
  let last = readConnected(agent);
  onChange(last);
  let off = null;
  try {
    off = agent?.relays?.onChange?.(() => {
      const now = readConnected(agent);
      if (now === last) return;
      last = now;
      onChange(now);
    }) ?? null;
  } catch { off = null; }
  return () => { try { off?.(); } catch { /* already gone */ } };
}
