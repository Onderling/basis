/**
 * ownAsk — a device never answers its own catch-up ask.
 *
 * A restored device holds the person's old per-circle address again (it re-derives it from the phrase), so an ask it
 * sends to that address can come back to itself. Answering it would tell the device "nothing more here" from its own
 * empty log, and the restore's hold (restoreHold.js) would lift on it. So while it holds, the device's asks carry this
 * start's ask id (`asker`), and the serving side of every catch-up lane skips an ask that carries its own.
 *
 * @param {(() => string|null)|null} askerId  this device's ask id for this start, or null (nothing is tagged)
 * @returns {{ isOwnAsk: (payload: object) => boolean, askerField: () => ({asker?: string}) }}
 */
export function ownAsk(askerId) {
  const mine = () => { try { return typeof askerId === 'function' ? askerId() : null; } catch { return null; } };
  return {
    isOwnAsk: (payload) => {
      const id = mine();
      return typeof id === 'string' && id !== '' && payload?.asker === id;
    },
    askerField: () => {
      const id = mine();
      return typeof id === 'string' && id ? { asker: id } : {};
    },
  };
}
