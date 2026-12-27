/**
 * The contact-DM store — the durable home of 1:1 threads (the G18 fix's storage half), shared
 * web ≡ mobile so the two shells cannot drift on where a DM turn (or a received peer-wire file)
 * lives. Web backs it with IndexedDB, mobile with AsyncStorage; both hand in only a DataSource.
 *
 * A DM thread is scope 'dm' — a 1:1 conversation, not a circle — so this is NOT a second circle
 * store (the one-store-per-circle rule names this module as the allowed constructor for exactly
 * that reason). The wrapper narrows the store to the `{ addItems, listOpen }` surface
 * `createAddressedDeliver` persists through.
 */
import { createCircleStores, memoryDataSource } from '@onderling/item-store';

/**
 * @param {object} a
 * @param {object|null} [a.dataSource]  persistence seam; null → in-memory (ephemeral across boots)
 * @param {string} [a.localActor]       who `addItems` records as the actor when the caller names none
 * @returns {{ addItems: Function, listOpen: Function, dropHeld: Function }}
 */
export function createContactDmStore({ dataSource = null, localActor = 'me' } = {}) {
  const store = createCircleStores({ dataSource: dataSource ?? memoryDataSource() }).getStore('dm');
  return {
    addItems: async (drafts, ctx = {}) => {
      const out = [];
      for (const d of drafts) {
        out.push(await store.put({ type: d.type, text: d.text, source: d.source }, { by: ctx.actor ?? localActor }));
      }
      return out;
    },
    listOpen: async () => store.list(),
    /** Turns of thread `from` up to `at` go to thread `to` (a contact re-filed under another persona). @returns {Promise<number>} */
    moveThread: async (from, to, at) => {
      const rows = (await store.list()).filter((r) => r?.source?.dm === true && r.source.threadKey === from && (r.source.receivedAt ?? r.source.sentAt ?? 0) <= at);
      for (const r of rows) await store.put({ ...r, source: { ...r.source, threadKey: to } }, { by: r.createdBy ?? localActor });
      return rows.length;
    },
    /** Take the remark off a stored turn, when it is one the person may put away. @returns {Promise<boolean>} */
    dropHeld: async (messageId, may) => {
      const row = (await store.list()).find((r) => r?.source?.nonce === messageId && may(r.source.held));
      if (!row) return false;
      const { held, ...source } = row.source;   // eslint-disable-line no-unused-vars
      await store.put({ ...row, source }, { by: row.createdBy ?? localActor });
      return true;
    },
  };
}
