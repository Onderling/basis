/**
 * One fake NKN network for tests: a client's address follows its seed (two clients on one seed share it), and a send
 * reaches EVERY open client at the address, the sender's own included: what real NKN did in the probe of 2026-12-04.
 * `made` lists every client opened, in order; each records what it `sent`.
 */
export function fakeNknNetwork(made = []) {
  const seedTag = (s) => (typeof s === 'string' ? s : Buffer.from(s ?? []).toString('hex')).slice(0, 12);
  return {
    Client: function (opts) {
      const c = {
        opts, addr: opts?.seed ? `nkn.${seedTag(opts.seed)}` : `nkn.anon${made.length}`, closed: false, sent: [],
        handlers: { connect: [], message: [], error: [] },
        on(ev, cb) { (this.handlers[ev] ??= []).push(cb); },
        async send(to, payload) {
          this.sent.push({ to, payload });
          for (const d of made.filter((x) => x.addr === to && !x.closed)) {
            queueMicrotask(() => { for (const cb of d.handlers.message) cb({ src: c.addr, payload: Buffer.from(payload) }); });
          }
        },
        close() { this.closed = true; },
      };
      queueMicrotask(() => { for (const cb of c.handlers.connect) cb(); });
      made.push(c);
      return c;
    },
    made,
  };
}
