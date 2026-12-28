// The scannable invite: a phone camera opens the HOSTED app with ?join=<invite> (+ the admin's relay).
// The link must point at wherever THIS app is served — a site root, or a path under a site such as
// https://onderling.org/basis/ — so it is derived from the page's own location, never a hardcoded root.
// (2026-09-07: the first hosted build lived under /basis/ and its QR pointed at the site root, which
// is the website, not the app.)
import { isRelayUrl } from './connectionPoints.js';

/** The app's own base URL: origin + directory of the page (index.html and any file name stripped). */
export function appBaseUrl(loc) {
  const dir = String(loc.pathname || '/').replace(/[^/]*$/, '');   // drop the last segment when it is a file
  return `${loc.origin}${dir.endsWith('/') ? dir : `${dir}/`}`;
}

/**
 * The name a relay's tester code rides under, in the link's FRAGMENT (`#relaycode=`), never its query: a fragment is not
 * sent with the first page request, nor in a same-origin Referer, so no server log holds it. Not `code` either: that is
 * the sign-in callback's (OIDC) on the same page.
 */
export const RELAY_CODE_PARAM = 'relaycode';

/**
 * The deep link for an invite URI, optionally carrying the relay to dial and that relay's tester code. Same encoding the
 * reader expects. The code rides only WITH its relay: pass it only when the inviter uses that relay (the caller reads it
 * from its own `relayCodes` for exactly that address), and it is dropped when there is no relay.
 */
export function inviteDeepLink(loc, inviteUri, relayUrl, relayCode = null) {
  return `${appBaseUrl(loc)}?join=${encodeURIComponent(inviteUri)}`
    + (relayUrl ? `&relay=${encodeURIComponent(relayUrl)}` : '')
    + (relayUrl && typeof relayCode === 'string' && relayCode ? `#${RELAY_CODE_PARAM}=${encodeURIComponent(relayCode)}` : '');
}

/**
 * The relay and its tester code a link carries (`?relay=…#relaycode=…`): the relay from the query, the code from the
 * fragment, and the code only beside a usable relay address, since a code means nothing without the relay it is for.
 * @param {string} text  a link, or a page's own `search + hash`
 * @returns {{relayUrl: string|null, relayCode: string|null}}
 */
export function linkRelayCode(text) {
  const raw = typeof text === 'string' ? text.trim() : '';
  const hashAt = raw.indexOf('#');
  const before = hashAt >= 0 ? raw.slice(0, hashAt) : raw;
  const query = before.includes('?') ? new URLSearchParams(before.slice(before.indexOf('?') + 1)) : null;
  const fragment = hashAt >= 0 ? new URLSearchParams(raw.slice(hashAt + 1)) : null;
  const relay = query?.get('relay') ?? null;
  const relayUrl = isRelayUrl(relay) ? relay.trim() : null;
  const code = (fragment?.get(RELAY_CODE_PARAM) ?? '').trim();
  return { relayUrl, relayCode: relayUrl && code ? code : null };
}

/**
 * The address a page shows once it has read a link's tester code: the same, without `relaycode` in its fragment, nor in
 * its query (a link written before the code moved to the fragment), or null when it carried none, so nothing needs
 * replacing. The shells put it in the address bar at once (never in the history).
 */
export function withoutRelayCode(href) {
  try {
    const u = new URL(href);
    const fragment = new URLSearchParams(u.hash.replace(/^#/, ''));
    if (!fragment.has(RELAY_CODE_PARAM) && !u.searchParams.has(RELAY_CODE_PARAM)) return null;
    fragment.delete(RELAY_CODE_PARAM);
    u.searchParams.delete(RELAY_CODE_PARAM);
    const rest = fragment.toString();
    return u.pathname + u.search + (rest ? `#${rest}` : '');
  } catch { return null; }
}

/**
 * Keep the tester code a link brought, for the relay it came with, through the one op (`set-relay-code`) — before that
 * relay is dialled, so the first register carries it. Nothing when the link brought none.
 */
export async function keepRelayCode(callSkill, { relayUrl, relayCode } = {}) {
  if (!relayUrl || !relayCode || typeof callSkill !== 'function') return false;
  try { return (await callSkill('basis', 'set-relay-code', { url: relayUrl, code: relayCode }))?.ok === true; } catch { return false; }
}

/**
 * The READER for everything this file writes — and for the two older invite shapes (2026-09-08).
 *
 * A QR built by `inviteDeepLink` is an ordinary https link carrying `?join=` and maybe `&relay=`. A phone
 * camera opens it in the browser, which is the point; but the NATIVE app's scanner only ever understood
 * `onderling-invite://` and `?invite=`, so scanning the app's own QR with the app did nothing. One reader,
 * both shells, so what one writes the other can always read.
 *
 * @param {string} text  a scanned code, a pasted link, or a bare invite URI
 * @returns {{inviteUri: string, relayUrl: string|null, relayCode: string|null}|null}  null when it is not an invite at all
 */
export function parseInviteDeepLink(text) {
  if (typeof text !== 'string') return null;
  const raw = text.trim();
  if (!raw) return null;
  // A bare invite URI (the scheme, or the JSON it wraps) — nothing to unpack, and no relay to learn.
  if (/^onderling-invite[:/]/i.test(raw) || raw.startsWith('{')) return { inviteUri: raw, relayUrl: null, relayCode: null };

  const q = raw.indexOf('?');
  if (q < 0) return null;
  const params = new URLSearchParams(raw.slice(q + 1).split('#')[0]);
  // `join` is what this file writes; `invite` is the older web-onboarding form. Either is the invite.
  const invite = params.get('join') ?? params.get('invite');
  if (!invite) return null;
  // Only a usable relay address is a relay (wss, or plain ws on the own network). A link that names anything else names
  // nothing; and its tester code only rides with it.
  return { inviteUri: invite, ...linkRelayCode(raw) };
}
