/**
 * testRelay — the relay a `*.relay.test.js` journey runs over, chosen by ENV.
 *
 * By default it starts an IN-PROCESS relay on an ephemeral port, exactly as every relay journey
 * did before: fast, isolated, no ports to collide, torn down with the suite.
 *
 * Set `ONDERLING_RELAY_URL` and the same journeys run against an EXTERNAL relay instead — the
 * containerised image, or the deployed one:
 *
 *   ONDERLING_RELAY_URL=ws://127.0.0.1:8787            npx vitest run test/**\/*.relay.test.js
 *   ONDERLING_RELAY_URL=wss://relay.example.com        npx vitest run test/**\/*.relay.test.js
 *
 * WHY this exists: `deploy/smoke` proves a deployment speaks the wire protocol (register, deliver,
 * hold, fan out). It cannot prove that PEOPLE's journeys work over it — circles, membership folds,
 * sealed content, the enroll ceremony. Those walks already exist here; they were simply nailed to
 * an in-process relay. One indirection turns the whole set into the acceptance suite for a real
 * deployment, which is the honest way to answer "is the new relay actually good?" — the same
 * corridor a person walks, over the socket they will really use.
 *
 * Contract: the returned `close()` is a no-op for an external relay (a test must never shut down a
 * server it did not start), so `afterAll` blocks stay identical either way.
 */
import { startRelay } from '@onderling/relay';

/**
 * @param {object} [opts]  passed through to `startRelay` when starting an in-process one
 * @returns {Promise<{url: string, external: boolean, close: () => Promise<void>}>}
 */
export async function startJourneyRelay(opts = {}) {
  const external = (process.env.ONDERLING_RELAY_URL ?? '').trim();
  if (external) {
    return { url: external, external: true, close: async () => { /* not ours to stop */ } };
  }
  const relay = await startRelay({ port: 0, log: false, ...opts });
  return {
    url: `ws://127.0.0.1:${relay.port}`,
    external: false,
    /** Every frame in BOTH directions — what the relay receives from a socket ('in') and what it sends to one ('out') —
     *  handed to `fn(raw, socketNo, dir)`, sockets numbered as they connect. For telling "never reached the relay" from
     *  "the relay forwarded it" from "it went to another socket". Returns a stop function. In-process relays only. */
    tapBoth(fn) {
      const ids = new WeakMap(); let n = 0;
      const attach = (s) => {
        if (!ids.has(s)) ids.set(s, ++n);
        const no = ids.get(s);
        const onIn = (raw) => { try { fn(raw, no, 'in'); } catch { /* a tap never breaks the relay */ } };
        s.on('message', onIn);
        const send = s.send.bind(s);
        s.send = (raw, ...rest) => { try { fn(raw, no, 'out'); } catch { /* a tap never breaks the relay */ } return send(raw, ...rest); };
        return () => { s.off('message', onIn); s.send = send; };
      };
      const offs = [...(relay.wss?.clients ?? [])].map(attach);
      const onConn = (s) => { offs.push(attach(s)); };
      relay.wss?.on('connection', onConn);
      return () => { relay.wss?.off('connection', onConn); for (const off of offs) off(); };
    },
    /** Every frame the relay RECEIVES from any socket, live and future, handed to `fn` (raw) — for asserting what the
     *  relay can see. Returns a stop function. In-process relays only. */
    tapFrames(fn) {
      const attach = (s) => { const on = (raw) => { try { fn(raw); } catch { /* a tap never breaks the relay */ } }; s.on('message', on); return () => s.off('message', on); };
      const offs = [...(relay.wss?.clients ?? [])].map(attach);
      const onConn = (s) => { offs.push(attach(s)); };
      relay.wss?.on('connection', onConn);
      return () => { relay.wss?.off('connection', onConn); for (const off of offs) off(); };
    },
    /**
     * A RELAY THAT MEDDLES (tamper scenarios: replay, reorder, withhold). Every frame the relay SENDS, to any socket, goes
     * through the mode set now: 'pass' sends it; 'record' sends it and keeps a copy; 'hold' keeps it unsent; 'drop'
     * throws it away. `replay()` sends every recorded frame again to the socket it went to; `release({ reverse })` sends
     * the held ones (last first, with reverse). The bytes are never changed: this is what a relay can do without a key.
     * `set(mode, { to })` limits the mode to the sockets that registered one of the addresses in `to` (the frames to
     * one device, for a case where only that device must miss a statement); every other socket passes. `set(mode, { sentBy, sentTo })`
     * limits it to the envelopes one address sends another (both read off the frame), wherever they registered; either
     * may be a list (a device's own address and its circle address: every envelope one device sends the other).
     * In-process relays only. Returns the controller; `stop()` puts every socket back.
     */
    meddle() {
      let mode = 'pass'; let only = null; let pair = null; let dropped = 0;
      const between = (raw, { sentBy, sentTo }) => {
        const has = (want, a) => (Array.isArray(want) ? want.includes(a) : want === a);
        try { const e = JSON.parse(String(raw))?.envelope; return has(sentBy, e?._from) && has(sentTo, e?._to); } catch { return false; }
      };
      const addressesOf = new WeakMap();   // socket → the addresses it registered
      const recorded = []; const held = [];
      const offs = [];
      const attach = (s) => {
        const send = s.send.bind(s);
        const mine = new Set(); addressesOf.set(s, mine);
        const onIn = (raw) => { try { const m = JSON.parse(String(raw)); if (m?.type === 'register' && typeof m.address === 'string') mine.add(m.address); } catch { /* binary */ } };
        s.on('message', onIn);
        s.send = (raw, ...rest) => {
          if (only && ![...mine].some((a) => only.has(a))) return send(raw, ...rest);
          if (pair && !between(raw, pair)) return send(raw, ...rest);
          if (mode === 'drop') { dropped += 1; return undefined; }
          if (mode === 'hold') { held.push(() => send(raw, ...rest)); return undefined; }
          if (mode === 'record') recorded.push(() => send(raw, ...rest));
          return send(raw, ...rest);
        };
        offs.push(() => { s.send = send; s.off('message', onIn); });
      };
      for (const s of relay.wss?.clients ?? []) attach(s);
      relay.wss?.on('connection', attach);
      const safe = (f) => { try { f(); } catch { /* a socket that closed meanwhile */ } };
      return {
        set(m, { to = null, sentBy = null, sentTo = null } = {}) {
          mode = m; only = Array.isArray(to) && to.length ? new Set(to) : null; pair = sentBy && sentTo ? { sentBy, sentTo } : null;
        },
        counts: () => ({ recorded: recorded.length, held: held.length, dropped }),
        replay() { const n = recorded.length; for (const f of recorded.splice(0)) safe(f); return n; },
        release({ reverse = false } = {}) { const list = held.splice(0); if (reverse) list.reverse(); for (const f of list) safe(f); return list.length; },
        stop() { relay.wss?.off('connection', attach); for (const off of offs) off(); mode = 'pass'; only = null; pair = null; },
      };
    },
    // the relay's own teardown is `stop` (it has no `close`): without it every relay a suite starts keeps its port
    close: async () => { try { await relay?.stop?.(); } catch { /* teardown is best-effort */ } },
  };
}

export default startJourneyRelay;
