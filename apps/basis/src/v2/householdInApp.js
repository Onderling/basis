/**
 * householdInApp — the household in a person's own app.
 *
 * A household bot's lists, chores and agenda are typed items in ONE circle store, under the bot's own circle id
 * (`householdCircleOf`, minted at its first boot). A person who links their Basis identity (`/koppel`) and says yes joins that circle from
 * their app: an invite bound to the chat key they linked, single use, for a day. The circle's rules are made the first
 * time someone is invited — the bot founds it, so the bot is its admin — so a household nobody takes into an app never
 * becomes a circle at all.
 */

import { quickCreateCircle } from './circleCreate.js';
import { buildCircleInviteUri } from './circleInvite.js';
import { inviteDeepLink } from './inviteDeepLink.js';

/**
 * @param {object} a
 * @param {Function} a.callSkill        the bot's own (owner) callSkill
 * @param {string} a.circleId           the household's circle id
 * @param {string} a.selfWebid          the bot's address (the invite names it as the admin to redeem with)
 * @param {() => string} a.name         the household's name, for the circle a joiner sees
 * @param {() => string|null} [a.relayUrl]  where the bot is, put on the invite
 * @param {(url: string) => string|null} [a.relayCodeFor]  that relay's tester code, put on the link beside it (never logged)
 * @param {(a: {circleId: string}) => any} [a.onCreated]  after founding: the bot's presence in the circle (as after a join)
 * @param {number} [a.hours]            how long an invite is good for
 * @param {(addr: string) => string} [a.identityOf]  an address → the person's canonical (chat) key
 * @param {() => string|null} [a.appUrl]  where the app is served: the invite is then also a link that opens it (`?join=`)
 */
export function createHouseholdInApp({ callSkill, circleId, selfWebid, name, relayUrl = null, relayCodeFor = null, onCreated = null, hours = 24, identityOf = (a) => a, appUrl = null } = {}) {
  if (typeof callSkill !== 'function' || !circleId || !selfWebid) throw new TypeError('createHouseholdInApp: callSkill, circleId and selfWebid are required');

  /** The household's circle rules, made once (the bot its founder and admin). */
  async function ensureCircle() {
    // one of the bot's circles already (the question the pair roster asks; a rules read answers in words)
    const mine = await callSkill('pinboard', 'listMyCircles', {}).catch(() => null);
    if ((mine?.circles ?? []).includes(circleId)) return { created: false };
    await quickCreateCircle({ callSkill, id: circleId, name: (typeof name === 'function' ? name() : name) || 'Huishouden' });
    if (typeof onCreated === 'function') { try { await onCreated({ circleId }); } catch { /* the next boot registers */ } }
    return { created: true };
  }

  /** An invite into the household's circle for ONE person: bound to their chat key, one use, `hours` long. */
  async function inviteFor(personKey) {
    if (typeof personKey !== 'string' || !personKey) return { ok: false, reason: 'no-key' };
    await ensureCircle();
    const inv = await buildCircleInviteUri({
      callSkill, circleId, adminPeerAddr: selfWebid, boundTo: personKey, boundForHours: hours,
      ...(typeof relayUrl === 'function' && relayUrl() ? { relayUrl: relayUrl() } : {}),
    });
    if (!inv?.uri) return { ok: false, reason: inv?.error ?? 'no-invite' };
    // …and as the link a phone opens: the app, with the invite (and where the bot is) — the same `?join=` its QR carries
    const base = typeof appUrl === 'function' ? appUrl() : null;
    let link = null;
    // the configured address names the app's FOLDER (`…/basis`, with or without a trailing slash): never read its last
    // part as a file name, which would send the link to the site's root instead of the app
    if (base) { try { const u = new URL(base); const dir = u.pathname.endsWith('/') ? u.pathname : `${u.pathname}/`; link = inviteDeepLink({ origin: u.origin, pathname: dir }, inv.uri, typeof relayUrl === 'function' ? relayUrl() : null, typeof relayUrl === 'function' && relayUrl() && typeof relayCodeFor === 'function' ? relayCodeFor(relayUrl()) : null); } catch { link = null; } }
    return { ok: true, uri: inv.uri, ...(link ? { link } : {}), expiresAt: inv.expiresAt ?? null };
  }

  /**
   * A person the bot no longer admits (`/revoke`) leaves the household's circle too: every roster address that is
   * theirs (resolved to their canonical key) is removed by the bot, its admin. Not on `/ontkoppel` — membership is the
   * circle's, and unlinking only drops the bot's knowledge of their key.
   */
  async function evict(personKey) {
    if (typeof personKey !== 'string' || !personKey) return { removed: 0 };
    const r = await callSkill('pinboard', 'listGroupMembers', { groupId: circleId }).catch(() => null);
    if (!Array.isArray(r?.members)) return { removed: 0, left: 1 };   // not read: nobody can say they are out
    const theirs = (r?.members ?? []).map((m) => m?.webid).filter((w) => typeof w === 'string' && w && w !== selfWebid && (w === personKey || identityOf(w) === personKey));
    let removed = 0; let left = 0; let keyKept = false;
    for (const memberWebid of theirs) {
      const out = await callSkill('pinboard', 'removeMember', { groupId: circleId, memberWebid, policy: 'graceful' }).catch(() => null);
      if (out && !out.error && out.ok !== false) { removed += 1; keyKept ||= out.keyChange === 'not-changed'; } else left += 1;
    }
    // `left`: still in the circle, the removal was not signed (a restored box whose history has not answered)
    return { removed, ...(left ? { left } : {}), ...(keyKept ? { keyKept } : {}) };   // out, but the circle's key did not change
  }

  return { ensureCircle, inviteFor, evict };
}
