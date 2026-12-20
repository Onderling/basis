/**
 * WALK ONLY, never merged. Where a phone's second goes: a line each second something ran (how late the thread was, and
 * each step's count and time), and a line of its own for every step of 150 ms or more, with how long ago it began, so a
 * stretch without any other line still says what was running in it. A step that waits is wall time: others run inside it.
 */
const now = () => (globalThis.performance?.now ? globalThis.performance.now() : Date.now());
let win = new Map(); let timer = null; let last = 0; let late = 0; let ticks = 0; let idle = 0;
const open = new Map();
const add = (k, ms) => { const e = win.get(k) ?? { n: 0, ms: 0 }; e.n += 1; e.ms += ms; win.set(k, e); arm(); };
const say = (s) => console.info(`[times] ${s}`);
export const count = (k) => add(k, 0);
export async function timed(k, fn) {
  const id = {}; const t = now(); open.set(id, k); arm();
  try { return await fn(); } finally {
    open.delete(id); const ms = now() - t; add(k, ms);
    if (ms >= 150) say(`step ${k} took ${Math.round(ms)} ms`);
  }
}
export function timedSync(k, fn) { const t = now(); try { return fn(); } finally { add(k, now() - t); } }
function arm() {
  idle = 0; if (timer) return;
  last = now(); ticks = 0;
  timer = setInterval(() => {
    const t = now(); late += Math.max(0, t - last - 100); last = t;
    if ((ticks += 1) % 10 && late < 1000) return;
    if (!win.size && !open.size) { if ((idle += 1) > 5) { clearInterval(timer); timer = null; } late = 0; return; }
    const still = new Map(); for (const k of open.values()) still.set(k, (still.get(k) ?? 0) + 1);
    say(`late ${Math.round(late)} ms | ${[...win].map(([k, e]) => `${k} ${e.n}x${e.ms >= 1 ? ` ${Math.round(e.ms)}ms` : ''}`).join(' | ')}${still.size ? ` | still running: ${[...still].map(([k, n]) => `${k}${n > 1 ? ` ${n}x` : ''}`).join(', ')}` : ''}`);
    win = new Map(); late = 0; ticks = 0;
  }, 100);
  timer.unref?.();
}
