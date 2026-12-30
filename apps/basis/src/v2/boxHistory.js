/**
 * THE BOX'S HISTORY MIRROR: the same mirror a phone runs into its pod, into a folder on the box's own shelf
 * (`exports/history/`, which the box's snapshot carries). Backing up the box is then no different from backing up any
 * agent: a box enrolled again from the phrase on another machine, with the folder put back before its first start,
 * hydrates it the way a phone hydrates its pod (`hydrateHistory`, every signed statement checked on arrival).
 *
 * Sealed to the agent's own seal-to-self strategy (the one the recovery file uses). Its seed lives in the box's vaults,
 * so the snapshot alone opens nothing, and the snapshot with the vault passphrase opens it as it opens the box's other
 * stores (an always-on box keeps its seed resident).
 *
 * What it keeps is a PERSON's record, by each kind's own declaration (decisions.md 2026-11-13): the people's
 * conversations with the bot stay out (a forget is final, and they age out). The reminder done-marks (`intention-done`)
 * are mirrored entries. Of the thread rows only their SETTINGS ride the mirror's head (memory mode, language), put back
 * at the restore where this box has no row of that id yet; nothing a person said (a pending ask) goes in.
 *
 * WITHIN ONE DATA VERSION: the head carries the data mark every host writes under (`DATA_MARK`, the declared data breaks). A folder written under
 * another mark is never read: it is set aside whole (`exports/history-other-version-<when>/`, kept, never opened) and
 * the mirror starts a new folder. Across a data break only the household file crosses. A head that will not open (the
 * folder was sealed by another box, another seed) cannot say its data version: it counts as another one, so the folder
 * is set aside once instead of being tried at every start. Only the newest `BOX_HISTORY_SET_ASIDE_KEPT` set-aside
 * folders are kept: the shelf does not grow by one folder per data break.
 */
import path from 'node:path';
import { existsSync, renameSync, readdirSync, rmSync } from 'node:fs';
import { createSealedPodDataSource } from '@onderling/pod-client';
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';
import { fileStorageBackend } from './boxStorage.js';
import { readHistoryHead, DATA_MARK } from './historyMirror.js';

/** The folder on the box's shelf the mirror writes into. */
export const BOX_HISTORY_DIR = path.join('exports', 'history');

/** How many set-aside history folders the box keeps (the newest); an older one is removed when a new one is set aside. */
export const BOX_HISTORY_SET_ASIDE_KEPT = param({ key: 'boxHistory.setAsideKept', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 3 });

/** The mark said for a head that is there but will not open: never a mark a box writes under. */
const UNREADABLE = '(a head this box cannot open)';

/** The fields of a thread row that ride the head: its settings, never what was said. */
const THREAD_SETTINGS = ['id', 'type', 'memory', 'lang'];
const settingsOf = (row) => Object.fromEntries(THREAD_SETTINGS.filter((k) => row?.[k] != null).map((k) => [k, row[k]]));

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

/** The marks the folder's heads name (a head under any space prefix), read through the sealed source. */
async function headMarksIn(folder, sealed) {
  const marks = new Set();
  for (const key of await folder.list('')) {
    if (!key.endsWith('history/head.json')) continue;
    // the file is listed, so a head that reads back as nothing would not open (sealed by another box, or broken)
    const head = await readHistoryHead(sealed, key.slice(0, -'head.json'.length));
    marks.add(head ? (head.mark ?? null) : UNREADABLE);
  }
  return marks;
}

/** Removes all but the newest `keep` set-aside folders beside `dir` (their names sort by the moment they were set aside). */
function pruneSetAside(dir, keep, logger) {
  const parent = path.dirname(dir);
  const stem = `${path.basename(dir)}-other-version-`;
  let names = [];
  try { names = readdirSync(parent).filter((n) => n.startsWith(stem)).sort(); } catch { return []; }
  const gone = names.slice(0, Math.max(0, names.length - Math.max(1, keep)));
  for (const n of gone) {
    try { rmSync(path.join(parent, n), { recursive: true, force: true }); }
    catch (err) { logger.warn?.(`[box-history] could not remove the old set-aside folder ${n}: ${err?.message ?? err}`); }
  }
  if (gone.length) logger.info?.(`[box-history] removed ${gone.length} older set-aside history folder(s); the newest ${Math.max(1, keep)} stay`);
  return gone;
}

/**
 * The agent options a box composes for its history: hand `agentOpts` to `createRealHouseholdAgent`.
 * @param {object} a
 * @param {string} a.dataDir  the box's data folder
 * @param {() => Promise<{list: Function, get: Function, put: Function}>} a.threads  the thread rows (`botThreads`' store)
 * @param {() => unknown} [a.onRestored]  rows were put back: whoever holds them in memory reads them again (the door,
 *   when it runs; a box without a door holds no rows in memory, so then nothing needs to)
 * @param {string} [a.mark]  the data mark (`DATA_MARK`, a test may name another)
 * @param {() => Date} [a.now]
 * @param {{info?: Function, warn?: Function}} [a.logger]
 */
export function boxHistoryComposition({ dataDir, threads, onRestored = null, mark = DATA_MARK, now = () => new Date(), logger = console }) {
  const dir = path.join(dataDir, BOX_HISTORY_DIR);
  const outcome = { setAside: null };
  return {
    dir,
    mark,
    outcome,
    agentOpts: {
      historyMark: mark,
      provisionHistoryMirror: async (strategy) => {
        let folder = folderPodSource(dir);
        let sealed = createSealedPodDataSource({ podSource: folder, podUrl: 'box://', strategy });
        // a folder of another data version is never read, and never written into: set aside whole, a new one begun
        const marks = existsSync(dir) ? await headMarksIn(folder, sealed) : new Set();
        if ([...marks].some((m) => m !== mark)) {
          const aside = `${dir}-other-version-${now().toISOString().replace(/[:.]/g, '-')}`;
          renameSync(dir, aside);
          outcome.setAside = aside;
          pruneSetAside(dir, BOX_HISTORY_SET_ASIDE_KEPT, logger);
          logger.warn?.(`[box-history] the history folder was written under another data version (${[...marks].map((m) => m ?? 'none').join(' ')}; this box: ${mark}). It is not read: set aside as ${aside}. Across a data break only the household file crosses.`);
          folder = folderPodSource(dir);
          sealed = createSealedPodDataSource({ podSource: folder, podUrl: 'box://', strategy });
        }
        return sealed;
      },
      historyHead: {
        snapshot: async () => ({ botThreads: ((await (await threads())?.list?.()) ?? []).map(settingsOf) }),
        // a row this box already holds stands: it was written here after the restore began
        restore: async (head) => {
          const rows = Array.isArray(head?.botThreads) ? head.botThreads : [];
          if (!rows.length) return 0;
          const store = await threads();
          let put = 0;
          for (const row of rows) {
            if (typeof row?.id !== 'string' || !row.id) continue;
            if ((await store.get(row.id)) != null) continue;
            await store.put(settingsOf(row));
            put += 1;
          }
          if (put) await onRestored?.();
          return put;
        },
      },
    },
  };
}
