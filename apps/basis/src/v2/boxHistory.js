/**
 * THE BOX'S HISTORY MIRROR: the same mirror a phone runs into its pod, into a folder on the box's own shelf
 * (`exports/history/`, which the box's snapshot carries). Backing up the box is then no different from backing up any
 * agent: a box restored on another machine with its phrase hydrates the folder the way a phone hydrates its pod
 * (`hydrateHistory`, every signed statement checked on arrival), within one version.
 *
 * Sealed to the agent's own seal-to-self strategy (the one the recovery file uses), so the folder is opaque to whoever
 * holds the snapshot. What the box keeps beyond a person's record rides along:
 *   - the bot's turns with each person (`assistant-turn`): a person's own mirror leaves their assistant conversation
 *     out, but on a box those turns are the box's own record of its door;
 *   - the thread rows (memory mode, language, a pending ask), which are not log entries: in the mirror's head, written
 *     at every flush, put back at the restore where this box has no row of that id yet.
 * The reminder done-marks (`intention-done`) are mirrored entries already.
 */
import path from 'node:path';
import { isMirroredKind } from '@onderling/item-store';
import { createSealedPodDataSource } from '@onderling/pod-client';
import { fileStorageBackend } from './boxStorage.js';
import { ASSISTANT_TURN_KIND } from './botThreads.js';

/** The folder on the box's shelf the mirror writes into. */
export const BOX_HISTORY_DIR = path.join('exports', 'history');

/** What the box's mirror keeps: a person's record, and the bot's turns with each person. */
export const boxHistoryKeeps = (e) => e?.type === ASSISTANT_TURN_KIND || isMirroredKind(e?.type);

/** A pod-source shape (`read → {content}`, a 404 for a missing one; `write`; `delete`; `list`) over a directory. */
function folderPodSource(dir) {
  const files = fileStorageBackend(dir);
  return {
    async read(uri) {
      const got = await files.get(uri);
      if (got == null) { const e = new Error('not-found'); e.status = 404; throw e; }
      return { content: String(got.bytes) };
    },
    async write(uri, body) { await files.put(uri, String(body)); },
    async delete(uri) { await files.delete(uri); },
    async list(prefix) { return files.list(prefix); },
  };
}

/**
 * The agent options a box composes for its history: hand `agentOpts` to `createRealHouseholdAgent`.
 * @param {object} a
 * @param {string} a.dataDir  the box's data folder
 * @param {() => Promise<{list: Function, get: Function, put: Function}>} a.threads  the thread rows (`botThreads`' store)
 * @param {() => unknown} [a.onRestored]  rows were put back: whoever holds them in memory reads them again
 */
export function boxHistoryComposition({ dataDir, threads, onRestored = null }) {
  const dir = path.join(dataDir, BOX_HISTORY_DIR);
  return {
    dir,
    agentOpts: {
      provisionHistoryMirror: async (strategy) => createSealedPodDataSource({ podSource: folderPodSource(dir), podUrl: 'box://', strategy }),
      historyMirrorKeeps: boxHistoryKeeps,
      historyHead: {
        snapshot: async () => ({ botThreads: (await (await threads())?.list?.()) ?? [] }),
        // a row this box already holds stands: it was written here after the restore began
        restore: async (head) => {
          const rows = Array.isArray(head?.botThreads) ? head.botThreads : [];
          if (!rows.length) return 0;
          const store = await threads();
          let put = 0;
          for (const row of rows) {
            if (typeof row?.id !== 'string' || !row.id) continue;
            if ((await store.get(row.id)) != null) continue;
            await store.put(row);
            put += 1;
          }
          if (put) await onRestored?.();
          return put;
        },
      },
    },
  };
}
