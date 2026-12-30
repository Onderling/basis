/**
 * botUsers — the people a hosting bot serves: each is a contact with a channel (the door they came in by) and a role.
 *
 * A household bot runs as its own node and serves several people over its doors (Telegram, the web contact thread,
 * later WhatsApp). Each admitted person becomes one contact, keyed `<channel>:<uid>`, carrying:
 *   - `channel` — one of `CHANNELS` (a closed set, membership-tested);
 *   - `role` — from core's `ROLES`: `admin` for the bot's admin, `member` for everyone else.
 * The first person admitted is the admin, unless the bot was started naming its admin (`adminUid`), and then that
 * person is, whoever came first. Three levels exist on a bot: ROOT is whoever can open the machine's vault — never a
 * role, never reachable from a door; ADMIN is the admin-role contact; MEMBER is every other admitted contact.
 *
 * Pure over an injected store (`get`/`put`/`list` of rows by id): where the contacts are kept is the host's choice.
 */
import { ROLES } from '@onderling/core';
import { CHANNELS, isChannel } from '@onderling/item-types';

// The doors a person can be admitted by are the contact type's own closed set.
export { CHANNELS, isChannel };

/**
 * The admitted person a name or contact id means, among the book's rows: the id first, else the display name (any
 * case). One rule for the book's own changes and for the question that asks before one.
 * @param {Array<{id: string, displayName?: string}>} rows
 * @param {string} nameOrId
 * @returns {object|null}
 */
export function personNamed(rows, nameOrId) {
  const want = String(nameOrId ?? '').trim();
  if (!want) return null;
  return (rows ?? []).find((r) => r?.id === want) ?? (rows ?? []).find((r) => (r?.displayName ?? '').toLowerCase() === want.toLowerCase()) ?? null;
}

/**
 * A person's chat key on the bot, or null: the one their `/koppel` offer named and signed (a door row: Telegram), or —
 * on the inbox door — the row's own id (the book does not repeat it as `pubKey`). It is the person's ADDRESS — where the
 * household's circle and its rows reach them — NEVER their identity: every device of theirs holds it, a revoked one too,
 * so no turn is ever accepted by it. A linked row is found by its ROOT (`linkedRoot`) only, through a device statement.
 */
export function linkedKeyOf(row) {
  if (!row || typeof row !== 'object') return null;
  if (row.channel === 'web') return typeof row.id === 'string' && row.id ? row.id : null;
  // a door row: only while it is linked (its root recorded) — a chat identity left from before is nobody's
  return typeof row.linkedRoot === 'string' && row.linkedRoot && typeof row.pubKey === 'string' && row.pubKey ? row.pubKey : null;
}

/**
 * @param {object} a
 * @param {{get: (id: string) => Promise<object|null>, put: (row: object) => Promise<object>, list: () => Promise<object[]>}} a.store
 * @param {string|null} [a.adminUid]  the uid (on any channel) the bot was started naming as its admin
 * @param {() => void} [a.onChange]  told when someone comes, goes or gets another role (Telegram's menus follow it)
 */
export function createBotUsers({ store, adminUid = null, onChange = null } = {}) {
  if (!store || typeof store.get !== 'function' || typeof store.put !== 'function' || typeof store.list !== 'function') {
    throw new TypeError('createBotUsers: a store with get/put/list is required');
  }
  // A door-shaped id for a keyless person (`telegram:<uid>`); a web person's id IS their webid (the contact row the
  // card made), so both doors reach the gate with the row's own id.
  const idOf = (channel, uid) => (channel === 'web' ? uid : `${channel}:${uid}`);
  const changed = (out) => { try { onChange?.(); } catch { /* a listener must not undo the change */ } return out; };

  return {
    idOf,
    /**
     * Admit a person on a door: their contact, created on first sight. Admitting again keeps the contact and its
     * role, and takes a new display name when one is given.
     * An inbox-door person admitted with a device statement (`linkedRoot`, the ROOT it chains to — "an agent they
     * admitted with") keeps that root on the row; from then on the row is theirs only through a statement (`find`).
     * @param {{channel: string, uid: string|number, displayName?: string|null, linkedRoot?: string|null}} who
     */
    async admit({ channel, uid, displayName = null, role: asked = null, linkedRoot = null } = {}) {
      if (!isChannel(channel)) throw new Error(`botUsers: unknown channel "${channel}" (one of ${CHANNELS.join(', ')})`);
      const u = uid == null ? '' : String(uid).trim();
      if (!u) throw new Error('botUsers: a uid is required');
      const id = idOf(channel, u);
      const name = typeof displayName === 'string' && displayName.trim() ? displayName.trim() : null;
      const root = channel === 'web' && typeof linkedRoot === 'string' && linkedRoot ? linkedRoot : null;
      const known = await store.get(id);
      if (known) {
        // admitted again with a statement: a row without a root takes it (a row with another root keeps its own)
        if (root && !known.linkedRoot) return changed(await store.put({ ...known, hidden: false, linkedRoot: root, ...(name ? { displayName: name } : {}) }));
        // Admitted again after a revoke (a new code): the row comes back, with the role it had.
        const back = known.hidden ? { ...known, hidden: false } : known;
        if (known.hidden && typeof store.unhide === 'function') await store.unhide(id);
        if (back !== known) return changed(await store.put({ ...back, ...(name ? { displayName: name } : {}) }));
        if (name && name !== back.displayName) return store.put({ ...back, displayName: name });
        return known;
      }
      const named = adminUid != null && String(adminUid) === u;
      const anyAdmin = (await store.list()).some((r) => r?.role === ROLES.ADMIN);
      // the admin is the named one, or the first; anyone else the role their code carried (an invite's), else a member
      const role = named || (adminUid == null && !anyAdmin) ? ROLES.ADMIN : (['member', 'coordinator', 'observer'].includes(asked) ? asked : ROLES.MEMBER);
      return changed(await store.put({ id, type: 'contact', channel, uid: u, role, ...(name ? { displayName: name } : {}), ...(root ? { linkedRoot: root } : {}) }));
    },
    /** Every admitted person (a revoked one is not), in the order they were admitted. */
    async list() { return (await store.list()).filter((r) => r && isChannel(r.channel) && !r.hidden); },
    /**
     * The admitted person behind a door's uid, or null (never admitted, or revoked). At the inbox door a uid is a key:
     * the row of that key — or, for a turn whose device statement the door verified (`linkedRoot`, the ROOT it chains
     * to), the Telegram person's row that linked that root (their Basis identity, `/koppel`) — one person. The key a
     * turn came from never finds a linked row by itself: every device of the person holds it, a revoked one too.
     * @param {string} channel
     * @param {string} uid
     * @param {{linkedRoot?: string|null}} [o]
     */
    /** An inbox-door row admitted the OLD way (no root): its person re-links with `/start <code>` from their app. */
    async needsRelink(channel, uid) {
      if (channel !== 'web') return false;
      const row = await store.get(idOf(channel, String(uid ?? '').trim()));
      return !!row && !row.hidden && !row.linkedRoot;
    },
    async find(channel, uid, { linkedRoot = null } = {}) {
      const u = String(uid ?? '').trim();
      const row = await store.get(idOf(channel, u));
      // an inbox-door row admitted WITH a statement is found only through one chaining to its root: the key a turn came
      // from is held by every device of the person, a revoked one too
      // — and a row admitted the old way (no root) is not kept by its key at all: it re-links with `/start <code>`
      if (row && !row.hidden) return (channel === 'web' && (!row.linkedRoot || row.linkedRoot !== linkedRoot)) ? null : row;
      if (channel !== 'web' || typeof linkedRoot !== 'string' || !linkedRoot) return null;
      return (await store.list()).find((r) => r && !r.hidden && r.linkedRoot === linkedRoot) ?? null;
    },
    /**
     * Link a person's Basis identity to their row: the row records their ROOT (what a turn is checked against) and the
     * chat identity their offer named (what names them in the household's circle). One root per row, one row per root,
     * and the chat identity on no other row: refused when either is already elsewhere (or is an inbox-door person's
     * own); a row linked to another root is refused; the same root on the same row is a no-op.
     * @param {string} id
     * @param {{root: string, webid: string}} who
     * @returns {Promise<{ok: true, already?: true}|{ok: false, reason: 'no-row'|'key-on-another-row'|'row-has-a-key'}>}
     */
    async linkKey(id, { root, webid } = {}) {
      const r0 = String(root ?? '').trim();
      const w = String(webid ?? '').trim();
      const rows = (await store.list()).filter((r) => r && !r.hidden);
      const row = rows.find((r) => r.id === id);
      if (!row || !r0 || !w) return { ok: false, reason: 'no-row' };
      if (row.linkedRoot === r0) return { ok: true, already: true };
      if (rows.some((r) => r.id !== id && (r.linkedRoot === r0 || r.id === w || r.pubKey === w))) return { ok: false, reason: 'key-on-another-row' };
      if (row.linkedRoot) return { ok: false, reason: 'row-has-a-key' };
      await store.put({ ...row, linkedRoot: r0, pubKey: w });
      return { ok: true };
    },
    /** Drop a row's link (`/ontkoppel`): no device of that root speaks as the row any more. Says which root and identity went. */
    async unlinkKey(id) {
      const row = await store.get(id);
      if (!row?.linkedRoot) return { ok: false, reason: 'no-key' };
      const { pubKey: key = null, linkedRoot: root, ...rest } = row;
      await store.put({ ...rest, linkedRoot: null, pubKey: null });
      return { ok: true, root, key };
    },
    /**
     * Drop a person: they are no longer admitted and need a new code. Named by display name or contact id.
     * @returns {Promise<object|null>} the row that was revoked, or null when nobody matched
     */
    /**
     * Give an admitted person a role (below admin: coordinator · member · observer). Named by display name or id.
     * @returns {Promise<object|null>} the row as it is now, or null when nobody matched
     */
    async setRole(nameOrId, role) {
      const want = String(nameOrId ?? '').trim();
      if (!want || !['coordinator', 'member', 'observer'].includes(role)) return null;
      const row = personNamed((await store.list()).filter((r) => r && isChannel(r.channel) && !r.hidden), want);
      if (!row || row.role === ROLES.ADMIN) return null;
      return changed(await store.put({ ...row, role }));
    },
    async revoke(nameOrId) {
      const want = String(nameOrId ?? '').trim();
      if (!want) return null;
      const all = (await store.list()).filter((r) => r && isChannel(r.channel));
      const row = personNamed(all.filter((r) => !r.hidden), want);
      // somebody dropped before: the same command again finishes what could not be done then (the household's circle)
      if (!row) return personNamed(all.filter((r) => r.hidden), want) ?? null;
      if (typeof store.hide === 'function') await store.hide(row.id);
      else await store.put({ ...row, hidden: true });
      return changed(row);
    },
    /** @param {string} contactId */
    async roleOf(contactId) { return (await store.get(contactId))?.role ?? null; },
    /** @param {string} contactId */
    async isAdmin(contactId) { return (await store.get(contactId))?.role === ROLES.ADMIN; },
  };
}

/**
 * The bot's people kept where every contact is kept: the contact book, through the waist (`listContacts` /
 * `addContact`). A person is one keyless row there — the door-shaped webid (`telegram:<uid>`), the door, the role.
 * @param {(app: string, op: string, args: object) => Promise<any>} callSkill  the host's own (owner) callSkill
 */
export function contactBookStore(callSkill) {
  const rows = async () => {
    const r = await callSkill('pinboard', 'listContacts', {});
    const list = Array.isArray(r) ? r : (r?.contacts ?? r?.items ?? []);
    return list.filter((c) => c && isChannel(c.channel)).map(toUser);
  };
  const toUser = (c) => ({
    id: c.webid, type: 'contact', channel: c.channel, uid: c.channel === 'web' ? c.webid : String(c.webid).slice(c.channel.length + 1), role: c.role ?? null,
    ...(c.displayName ? { displayName: c.displayName } : {}),
    ...(c.hidden ? { hidden: true } : {}),
    // a door row that linked its person's Basis identity (`/koppel`): the root a turn is checked against, and the chat
    // identity that names them in the household's circle; an inbox-door row's key is its id
    ...(typeof c.linkedRoot === 'string' && c.linkedRoot ? { linkedRoot: c.linkedRoot } : {}),
    ...(c.channel !== 'web' && typeof c.pubKey === 'string' && c.pubKey ? { pubKey: c.pubKey } : {}),
  });
  return {
    async get(id) { return (await rows()).find((u) => u.id === id) ?? null; },
    // A revoked person's row is HIDDEN in the book (the book's own flag), not deleted: a new code brings it back.
    async hide(id) { await callSkill('pinboard', 'setContactHidden', { webid: id, hidden: true }); },
    async unhide(id) { await callSkill('pinboard', 'setContactHidden', { webid: id, hidden: false }); },
    async list() { return rows(); },
    async put(user) {
      const r = await callSkill('pinboard', 'addContact', {
        webid: user.id, channel: user.channel, role: user.role, ...(user.displayName ? { displayName: user.displayName } : {}),
        ...('pubKey' in user ? { pubKey: user.pubKey ?? null } : {}),
        ...('linkedRoot' in user ? { linkedRoot: user.linkedRoot ?? null } : {}),
      });
      if (r?.ok === false || r?.error) throw new Error(`botUsers: the contact book refused ${user.id} (${r.error ?? 'refused'})`);
      return user;
    },
  };
}

/**
 * A door's admission: who may talk to the bot, and their tier in the host's gate.
 *
 * With `admission` (the box): an admitted person goes on; a bootstrap uid (the admin named at start, a configured
 * allow-list) is admitted without a code; anyone else must send `/start <code>` — a valid, unspent code of the open
 * cohort admits them (the line is consumed), anything else is refused with the reason. A revoked person is not
 * admitted and their tier is cleared from the gate. Without `admission`, everyone the door is handed is admitted.
 * The role becomes the tier (set again only when it changed, so a demotion reaches the gate on the next message).
 * @param {object} a
 * @param {ReturnType<typeof createBotUsers>} a.users
 * @param {(callerId: string, role: string) => Promise<void>} a.setDoorCaller  the host agent's
 * @param {(callerId: string) => Promise<void>} [a.clearDoorCaller]  the host agent's: a revoked person's tier goes
 * @param {ReturnType<import('./botAdmission.js').createBotAdmission>} [a.admission]
 * @param {Array<string|number>} [a.bootstrapUids]
 * @returns {(who: {channel: string, uid: string, displayName?: string|null, text?: string}) =>
 *           Promise<string | {id: string, consumed: true} | {refused: string}>}
 */
export function createDoorAdmit({ users, setDoorCaller, clearDoorCaller = null, admission = null, bootstrapUids = [], onAdmittedWith = null }) {
  if (!users || typeof users.admit !== 'function') throw new TypeError('createDoorAdmit: users are required');
  if (typeof setDoorCaller !== 'function') throw new TypeError('createDoorAdmit: setDoorCaller is required');
  const tiered = new Map();   // callerId → the role last set in the gate
  const bootstrap = new Set(bootstrapUids.filter((u) => u != null && String(u).trim()).map((u) => String(u).trim()));
  const tier = async (row) => {
    if (tiered.get(row.id) !== row.role) {
      await setDoorCaller(row.id, row.role);
      tiered.set(row.id, row.role);
    }
    return row.id;
  };
  const admit = async (who) => {
    const uid = String(who?.uid ?? '').trim();
    // a turn whose device statement the door verified names the ROOT it chains to: the row that linked that root
    const linkedRoot = typeof who?.linkedRoot === 'string' && who.linkedRoot ? who.linkedRoot : null;
    // Without admission (a door that admits everyone it is handed), every person is admitted.
    if (!admission) {
      const linked = linkedRoot && typeof users.find === 'function' ? await users.find(who.channel, uid, { linkedRoot }) : null;
      return tier(linked && linked.channel !== who.channel ? linked : await users.admit(who));
    }
    const known = typeof users.find === 'function' ? await users.find(who.channel, uid, { linkedRoot }) : null;
    // a row found through ANOTHER door (a Telegram person's row that linked this key) is never re-admitted here: that
    // would make the key a second row, a second person
    if (known) return tier(known.channel !== who.channel || known.displayName || !who.displayName ? known : await users.admit(who));
    // Not admitted (never, or revoked): the gate forgets any tier they had.
    const id = typeof users.idOf === 'function' ? users.idOf(who.channel, uid) : `${who.channel}:${uid}`;
    if (tiered.has(id)) { tiered.delete(id); if (typeof clearDoorCaller === 'function') await clearDoorCaller(id); }
    if (bootstrap.has(uid)) return tier(await users.admit(who));
    // The code: a field on the message (the bot's inbox — from the card), or `/start <code>` (Telegram's link).
    const m = /^\/start(?:@\S+)?\s+(\S+)/.exec(String(who?.text ?? '').trim());
    const code = typeof who?.admission === 'string' && who.admission ? who.admission : m?.[1];
    // a row admitted the old way (no root) is not kept by its key: one line to re-link, then the same /start as anyone
    if (!code) return { refused: (typeof users.needsRelink === 'function' && await users.needsRelink(who.channel, uid)) ? 'relink' : 'needs-code', id };
    // at the inbox door an admission is the person's own signed act (`/start <code>` from their app): without a device
    // statement it would make a row nobody can speak as — refused before the code is spent
    if (who.channel === 'web' && !linkedRoot) return { refused: 'relink', id };
    const r = await admission.redeem(code);
    if (!r.ok) return { refused: r.reason, id };
    const row = await users.admit({ ...who, role: r.role ?? null, ...(linkedRoot ? { linkedRoot } : {}) });
    // admitted WITH a device statement: the person's app hears it from the bot ("an agent I admitted with")
    if (linkedRoot && row?.linkedRoot === linkedRoot && typeof onAdmittedWith === 'function') {
      try { await onAdmittedWith(row, who); } catch { /* the admission stands; the app hears it on a later /start */ }
    }
    return { id: await tier(row), consumed: true };
  };
  /** The role this door last gave a person (their thread's tools follow it), or null (not admitted here). */
  admit.roleOf = (id) => tiered.get(id) ?? null;
  /** At start: every admitted person (the book; a revoked one is not in it) goes into the host's gate with their
   *  role, before they write — the box calls ops as a person (a reminder, the Sunday overview) after a restart too. */
  admit.atStart = async () => { let n = 0; for (const row of await users.list()) if (row?.id && row.role) { await tier(row); n += 1; } return n; };
  return admit;
}
