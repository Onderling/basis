/**
 * THE PERSON'S "+" THREADS ON A PHONE OR BROWSER, OPENED ONCE BY THE AGENT. The one store both shells paint and a
 * held connection card obeys (`connectionYes.js`). Its rows (each thread's memory setting) sit sealed in a store
 * BESIDE the settings store, local to the device, as the box keeps its own threads (`device-runner.mjs`): the name is
 * `STORAGE.plusThreads` (storageRegister.js), so a start-over and a fresh enrol remove it with the rest.
 *
 * FAILS CLOSED. A store that will not open, or holds what this device cannot read, keeps nothing: every thread is
 * `off` (so a held card is refused `not-asked`, never a card on a memory the person may have turned off), and the
 * notice names this store as `messages`, not the settings. One ROW that will not open (sealed under another key) is
 * set aside by the seal, the rest read: that person counts as `off` too, never as having no setting.
 */
import { reportNotReadable, notReadableStores } from '@onderling/local-store';
import { buildHouseholdDataSource, besidePersistDb, persistNameOf } from '../household/persist.js';
import { createBotThreads, memoryThreadStore, dataSourceRowStore, THREAD_ROW_PREFIX } from './botThreads.js';

/** What tells the store apart from the settings store it sits beside (`besidePersistDb`). */
export const PLUS_THREADS_SUFFIX = 'plus-threads';
/** How the notice names it, as a person reads it (local-store `STORE_KINDS`). */
const PLUS_THREADS_KIND = 'messages';

/**
 * @param {object} a
 * @param {object} a.deviceLog  the device log the turns are kept on
 * @param {object} [a.settingsPersistDb]  the settings store's persist args; absent → rows in RAM (tests, a bare agent)
 * @param {object|null} [a.strategy]  the device's content seal
 * @param {() => unknown} a.memoryDefault  the admin's `assistant.memoryDefault`
 */
export async function openPlusThreads({ deviceLog, settingsPersistDb = null, strategy = null, memoryDefault }) {
  const persistDb = settingsPersistDb ? { ...besidePersistDb(settingsPersistDb, PLUS_THREADS_SUFFIX), kind: PLUS_THREADS_KIND } : null;
  const name = persistDb ? persistNameOf(persistDb) : null;
  let rows = null;
  let unread = false;
  const setAside = new Set();   // the threads whose row would not open
  const onSetAside = (key) => { if (key.startsWith(THREAD_ROW_PREFIX)) setAside.add(decodeURIComponent(key.slice(THREAD_ROW_PREFIX.length))); };
  if (persistDb) {
    rows = await buildHouseholdDataSource(persistDb, { strategy, onSetAside }).catch(() => null);
    if (!rows) { unread = true; reportNotReadable({ name, kind: PLUS_THREADS_KIND, reason: 'open-failed' }); }
    else unread = notReadableStores().some((e) => e.name === name);
  }
  const threads = createBotThreads({
    eventLog: deviceLog,
    store: rows ? dataSourceRowStore(rows) : memoryThreadStore(),
    memoryDefault: (id) => (unread || setAside.has(id) ? 'off' : memoryDefault()),
  });
  await threads.load();
  return threads;
}
