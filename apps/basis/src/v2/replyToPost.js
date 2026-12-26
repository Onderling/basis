/**
 * Reply to a noticeboard post — the ONE path both shells take (web≡mobile by construction).
 *
 * The op (`pinboard.respondToItem`) sends the reply to the poster over the sealed wire and names who it
 * went to. This helper then persists OUR side of that exchange into the poster's contact thread, so the
 * conversation the reply starts is visible and durable on the replier's device too — and returns the
 * poster's address so the shell can open that thread right away.
 *
 * @param {object} a
 * @param {Function} a.callSkill         the waist (`callSkill(app, op, args)`)
 * @param {object|null} [a.contactChannel] the shell's contact-thread channel (durability is best-effort)
 * @param {Function} [a.notePeer]        make the poster a contact row, so the thread this reply starts
 *                                       is still reachable after the replier navigates away
 * @param {Function} [a.identityOf]      who the poster IS — a post carries whatever address its author
 *                                       spoke from, and a thread is keyed by the person (Frits
 *                                       2026-09-03), so the reply lands in the thread you already have
 *                                       with them instead of opening a second one
 * @param {string} a.itemId              the post
 * @param {string} a.body                the reply text
 * @returns {Promise<{ ok: boolean, toPubKey?: string|null, contactId?: string, error?: string }>}
 */
import { contactIdOf } from './contactId.js';
import { contactIdFor } from '../core/handlers/threadedChat.js';

export async function replyToPost({ callSkill, contactChannel = null, notePeer = null, identityOf = null, persona = null, itemId, body } = {}) {
  if (typeof callSkill !== 'function') throw new Error('replyToPost: callSkill required');
  let r;
  // a person's reply is a tap: it names its door, so the circle's capability set is asked at the waist (L1042)
  try { r = await callSkill('pinboard', 'respondToItem', { itemId, body }, { door: 'tap' }); }
  catch (err) { return { ok: false, error: err?.message ?? String(err) }; }
  if (!r || r.error || r.ok === false) return { ok: false, error: r?.error ?? 'reply-failed', ...(r?.refusal ? { refusal: r.refusal } : {}) };
  const addr = typeof r.toPubKey === 'string' && r.toPubKey ? r.toPubKey : null;
  const toPubKey = addr ? contactIdFor(identityOf, addr) : null;
  // Answering a post makes the poster a KNOWN PEER — the same first-DM rule a received file follows.
  // Without it the thread is a dead end: it opens once, and Contacts (which lists the peer graph) has
  // no row to reach it by afterwards. Walked on a phone, where the reply landed and then vanished.
  if (toPubKey && typeof notePeer === 'function') {
    try { await notePeer(toPubKey); } catch { /* a row is a convenience; the turn below still persists */ }
  }
  if (toPubKey && typeof contactChannel?.persistOutbound === 'function') {
    try {
      await contactChannel.persistOutbound({
        contactId: contactIdOf(toPubKey, persona), peerAddr: toPubKey, text: body, replyTo: itemId,
        messageId: r.itemId ? `post-reply-${r.itemId}` : undefined,
      });
    } catch { /* the reply is on the wire; a missing local copy is the lesser loss */ }
  }
  return { ok: true, toPubKey, contactId: contactIdOf(toPubKey, persona) };
}
