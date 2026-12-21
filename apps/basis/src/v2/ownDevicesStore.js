/**
 * The own-devices store — a host's OWN typed items: not a circle's, a person's (or a bot's) across their own devices.
 *
 * Keyed by the own-devices scope (the scope the grants lane already rides between a person's enrolled devices), so
 * that when it fans it reaches exactly those devices — a person's phone and web app, a bot and its companion — without
 * a rename or a move. It rides the items lane under that scope, fanned by the sibling carry only (a person's enrolled
 * devices; there is no roster) and caught up from siblings; a household bot has no siblings, so there it stays local.
 * On a household bot it holds the bot's own rows and the rows of the people it is the device for (a Telegram-only
 * person has no device of their own). Sealed at rest like every content store on the box.
 *
 * It is NOT a second circle store (the one-store-per-circle rule names this module as an allowed constructor for that
 * reason): no circle owns it, and nothing in it ever reaches a circle's members.
 */
import { createCircleStores, memoryDataSource } from '@onderling/item-store';
import { validate } from '@onderling/item-types';
import { OWN_DEVICES_SCOPE } from './grantsManifest.js';
import { buildHouseholdDataSource } from '../household/persist.js';
import { shellContentSeal } from './localStoreSeal.js';

/**
 * @param {object} [a]
 * @param {object|null} [a.dataSource]  the persistence seam (a sealed file on the box); null → in memory
 * @returns {import('@onderling/item-store').CircleItemStore}
 */
export function createOwnDevicesStore({ dataSource = null } = {}) {
  // validated against the dictionary: a row that is not a well-formed item never lands
  return createCircleStores({ dataSource: dataSource ?? memoryDataSource(), registry: { validate }, rootPrefix: 'mem://own/' }).getStore(OWN_DEVICES_SCOPE);
}

/**
 * The own store a shell hands its agent: built on first use (after the content key exists, so it is SEALED like the
 * shell's other content), over the shell's durable medium — IndexedDB on web, AsyncStorage on mobile, a file on the box.
 * No medium (a test, SSR) or a medium that fails → in memory: the person loses nothing they had before. A medium
 * that fails is SAID (one warning): what is kept this session is gone at the next start.
 * @param {object|null} persistDb  `buildHouseholdDataSource`'s descriptor (`{dbName, storeName}` · `{dbName, asyncStorage}` · `{path}`)
 * @returns {() => Promise<import('@onderling/item-store').CircleItemStore>}
 */
export function lazyOwnStore(persistDb) {
  let made = null;
  return () => (made ??= (async () => {
    let dataSource = null;
    if (persistDb) {
      try { dataSource = await buildHouseholdDataSource({ ...persistDb, kind: 'data' }, { strategy: shellContentSeal() }); } catch (err) {
        // said, never silent: the person's own rows (a circle's invite code, own lists) live in memory only this session
        // and are gone at the next start; a log that cannot say so cannot tell a lost code from one never written
        console.warn(`[own-store] the device's storage could not be opened (${err?.message ?? err}): own rows are kept in memory only this session`);
        dataSource = null;
      }
    }
    return createOwnDevicesStore({ dataSource });
  })());
}
