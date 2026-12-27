/**
 * basis-mobile v2 — the declared Me blocks for the Me panel (web: the reader in circleApp's showPersonaPanel): the
 * manifest's `meBlocks` (the identity line, the agents) filled through the shared `mijScreenBlocks`, read through Mij's
 * head while the panel is open. What the panel lists from them is the shared `mePanelView` (src/v2/personaPanel.js),
 * painted by PersonaPanelSheet; this only reads. `null` while the first read runs.
 */
import { useEffect, useState } from 'react';
import { mijScreenBlocks } from '../../../../basis/src/v2/mijScreen.js';

/**
 * @param {object} p
 * @param {boolean} p.open   read only while the panel is open
 * @param {Function} p.callSkill   the targeted 3-arg waist
 * @param {object} [p.sources]   what the blocks read beside the waist: `{ eventLog, circles, seenAt, myRefs, mijSelf,
 *   deviceId: () => id, deviceName: () => name, selfIn: (circleId) => webid }`
 * @param {object|null} [p.head]   Mij's head (`createScreenHead`)
 * @param {{current: boolean}|null} [p.landedByTab]   a tab landing reads the head as it is
 */
export function useMijBlocks({ open, callSkill, sources = {}, head = null, landedByTab = null }) {
  const [blocks, setBlocks] = useState(null);
  // a refold of Mij's head while it is shown (a circle's item, a log entry, a profile fact changed)
  useEffect(() => (open && head ? head.onUpdate((b) => setBlocks(b)) : undefined), [open, head]);
  useEffect(() => {
    if (!open) { setBlocks(null); return undefined; }
    let alive = true;
    (async () => {
      if (typeof callSkill !== 'function') return;
      const readMij = async () => mijScreenBlocks({ hostOps: {
        callSkill, eventLog: sources.eventLog ?? null, circles: sources.circles ?? [],
        seenAt: sources.seenAt ?? {}, myRefs: sources.myRefs ?? [],
        ...(typeof sources.selfIn === 'function' ? { selfIn: sources.selfIn } : {}),
        ...(sources.mijSelf ? { mijSelf: sources.mijSelf } : {}),
        deviceId: (() => { try { return sources.deviceId?.() ?? null; } catch { return null; } })(),
        deviceName: (() => { try { return sources.deviceName?.() ?? null; } catch { return null; } })(),
      } }).catch(() => []);
      // a tab landing reads the head as it is; any other way here (an edit, a sub-screen's back) reads again
      const byTab = landedByTab?.current === true;
      if (landedByTab) landedByTab.current = false;
      if (head && !byTab) head.invalidate();
      const key = JSON.stringify({ circles: (sources.circles ?? []).map((c) => c?.id).filter(Boolean).sort(), self: sources.mijSelf?.id ?? null });
      const b = head ? await head.land(key, readMij).catch(() => []) : await readMij();
      if (alive) setBlocks(b);
    })();
    return () => { alive = false; };
  }, [open, callSkill, sources, head]);   // eslint-disable-line react-hooks/exhaustive-deps
  return blocks;
}
