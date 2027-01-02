import { DELIVERY, deliveryAfterSend } from './deliveryState.js';
import { attachOutcome } from './attachStep.js';   // the one outcome shape every door ends in

/**
 * WHAT A "+" IN A CONTACT THREAD LEAVES BEHIND, for both shells.
 *
 * The thread's "+" runs `send-file` addressed to this contact. The op answers in the words of the old slash
 * door ("sent plant.png (390 bytes) → <the peer's key>"), which in a thread is noise at best and a key on
 * screen at worst. In a thread the answer is the bubble: the sent file is recorded on our side of the thread
 * (the same record a typed turn gets) and nothing else is said. Only what the bubble cannot say gets a line:
 * the file is waiting for them, or it did not reach them. A cancelled pick says nothing.
 *
 * The outcome is also a state on the shared delivery ladder (`deliveryState.js`), the one a circle bubble carries:
 * sent is `maybe-received` (the app's honesty rule), held is `pending`, not reached is `failed`. The shells keep it on
 * the bubble, so whatever paints an own bubble's state paints this one too.
 *
 * @param {object|null} r                 what the op answered
 * @param {object} deps
 * @param {{persistOutbound?: Function}|null} deps.channel   the shared contact-thread channel
 * @param {string} deps.contactId
 * @param {string} deps.peerAddr
 * @param {(key: string, params?: object) => string} deps.t
 * @returns {Promise<{ kind: string, file: object|null, messageId: string|null, state: string|null, say: string|null }>}
 *   `kind`: the one attach outcome (`attachOutcome`: sent · held · refused · cancelled)
 */
export async function settleContactAttach(r, { channel = null, contactId, peerAddr, t } = {}) {
  return { kind: attachOutcome(r).kind, ...(await settleOf(r, { channel, contactId, peerAddr, t })) };
}

async function settleOf(r, { channel, contactId, peerAddr, t }) {
  const file = r?.file && typeof r.file === 'object' && r.file.id ? r.file : null;
  if (file) {
    const messageId = `file-share-${file.id}`;
    try { await channel?.persistOutbound?.({ contactId, peerAddr, file, messageId }); } catch { /* the bubble below still shows it */ }
    return r.held === true
      ? { file, messageId, state: DELIVERY.PENDING, say: t('circle.attach.file_held', { name: file.name ?? '' }) }
      : { file, messageId, state: deliveryAfterSend(), say: null };
  }
  if (r?.code === 'cancelled') return { file: null, messageId: null, state: null, say: null };
  if (r?.code === 'not_reached') return { file: null, messageId: null, state: DELIVERY.FAILED, say: t('circle.attach.file_not_reached') };
  return { file: null, messageId: null, state: r?.error ? DELIVERY.FAILED : null, say: r?.error ?? null };
}
