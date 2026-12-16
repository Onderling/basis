/**
 * ownAsk — a device never answers its own catch-up ask.
 *
 * A restored device holds the person's old per-circle address again (it re-derives it from the phrase), so an ask it
 * sends to that address can come back to itself. Answering it would tell the device "nothing more here" from its own
 * empty log, and the restore's hold (restoreHold.js) would lift on it. So while it holds, the device's asks carry this
 * start's ask id (`asker`), and the serving side of every catch-up lane skips an ask that carries its own.
 *
 * AND AN ANSWER REPEATS IT. A member keeps an answer it could not deliver, also one to what the person's former phone
 * asked. It arrives as soon as the restored device listens at that address, and says what was so then. So the hold lifts,
 * and a search for the members' epoch counts, only on an answer that names this start's id (`answersAsk`). A search puts
 * an id of its own behind it (`searchAskId`), so one search never takes another's answer. What such an old answer carries
 * is read all the same: every statement proves itself.
 *
 * @param {(() => string|null)|null} askerId  this device's ask id for this start, or null (nothing is tagged)
 * @returns {{ isOwnAsk: (payload: object) => boolean, askerField: () => ({asker?: string}) }}
 */
export function ownAsk(askerId) {
  const mine = () => { try { return typeof askerId === 'function' ? askerId() : null; } catch { return null; } };
  return {
    isOwnAsk: (payload) => {
      const id = mine();
      return answersAsk(payload?.asker, id);
    },
    askerField: () => {
      const id = mine();
      return typeof id === 'string' && id ? { asker: id } : {};
    },
  };
}

/** The id the questions of one search carry: this start's, and the search's own behind it. */
export const searchAskId = (askerId, search) => `${askerId}/${search}`;

/** Does an answer that names `asker` answer a question of the start `askerId`, or of one of its searches? */
export const answersAsk = (asker, askerId) => typeof asker === 'string' && typeof askerId === 'string' && askerId !== ''
  && (asker === askerId || asker.startsWith(`${askerId}/`));

/** The ask id a question or an answer names, or null. */
export const askerOf = (payload) => (typeof payload?.asker === 'string' && payload.asker && payload.asker.length <= 64 ? payload.asker : null);

/** What an answer repeats of its question: the ask id, when it named one. */
export const answerTo = (payload) => { const asker = askerOf(payload); return asker ? { asker } : {}; };
