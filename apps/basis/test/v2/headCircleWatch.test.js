/**
 * A HEAD HEARS OF A CIRCLE IT DOES NOT KNOW YET. Vandaag and Mij are heads kept current by the circles' changes; they
 * read over the circle list the shell holds. A circle that arrives while the page is shown — joined on another device,
 * through an offer, made by an op — changes items in a circle that list does not hold: the list is re-read FIRST, then
 * the head hears the change, so the new circle's items show without a reload.
 */
import { describe, it, expect } from 'vitest';
import { watchCircleChanges, knowsNamedCircle } from '../../src/v2/headCircleWatch.js';

const source = () => { const fns = new Set(); return { on: (fn) => { fns.add(fn); return () => fns.delete(fn); }, fire: (cid) => { for (const f of fns) f(cid, { origin: 'test' }); } }; };
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('watchCircleChanges', () => {
  it('a change in a circle the list does not hold: the list is re-read, THEN the head hears it', async () => {
    const src = source(); const order = []; const known = new Set(['a']);
    const subscribe = watchCircleChanges({ onCircleChanged: src.on, knows: (cid) => known.has(cid), refresh: async () => { order.push('refresh'); known.add('b'); } });
    subscribe((cid) => order.push(`heard:${cid}:${known.has(cid)}`));
    src.fire('b'); await tick(); await tick();
    expect(order).toEqual(['refresh', 'heard:b:true']);
  });
  it('a change in a known circle is heard at once, nothing re-read', async () => {
    const src = source(); const order = [];
    const subscribe = watchCircleChanges({ onCircleChanged: src.on, knows: () => true, refresh: async () => order.push('refresh') });
    subscribe((cid) => order.push(`heard:${cid}`));
    src.fire('a');
    expect(order).toEqual(['heard:a']);
  });
  it('a refresh that fails still lets the head hear the change', async () => {
    const src = source(); const order = [];
    const subscribe = watchCircleChanges({ onCircleChanged: src.on, knows: () => false, refresh: async () => { throw new Error('offline'); } });
    subscribe((cid) => order.push(`heard:${cid}`));
    src.fire('z'); await tick(); await tick();
    expect(order).toEqual(['heard:z']);
  });
});

describe('a run of unknown circles (boot opens each circle in turn)', () => {
  // At boot every circle's open says 'opened', and the list read before it may not hold them all yet: one list re-read
  // per circle was N reads for one boot. Changes that come while a re-read waits or runs share it, plus ONE more after it.
  it('three unknown circles while a re-read runs: two re-reads in all, and each change is heard after one', async () => {
    const src = source(); const heard = []; const known = new Set(); let refreshes = 0; let release;
    const subscribe = watchCircleChanges({ onCircleChanged: src.on, knows: (cid) => known.has(cid), refresh: () => {
      refreshes += 1;
      if (refreshes === 1) return new Promise((r) => { release = () => { known.add('a'); r(); }; });
      known.add('b'); known.add('c'); return Promise.resolve();
    } });
    subscribe((cid) => heard.push(cid));
    src.fire('a'); await tick();
    src.fire('b'); src.fire('c'); await tick();
    expect(refreshes).toBe(1);
    release(); for (let i = 0; i < 6; i += 1) await tick();
    expect(refreshes).toBe(2);
    expect(heard.sort()).toEqual(['a', 'b', 'c']);
  });
  it('the re-read after is skipped when the one in flight already brought every waiting circle', async () => {
    const src = source(); const heard = []; const known = new Set(); let refreshes = 0; let release;
    const subscribe = watchCircleChanges({ onCircleChanged: src.on, knows: (cid) => known.has(cid), refresh: () => {
      refreshes += 1; return new Promise((r) => { release = () => { known.add('a'); known.add('b'); r(); }; });
    } });
    subscribe((cid) => heard.push(cid));
    src.fire('a'); await tick();
    src.fire('b'); await tick();
    release(); for (let i = 0; i < 6; i += 1) await tick();
    expect(refreshes).toBe(1);
    expect(heard.sort()).toEqual(['a', 'b']);
  });
});

describe('a circle held WITHOUT its name yet', () => {
  // The two-phone walk: one phone's list said "Circle without a name" for a circle whose own screen and the other phone
  // had the name. The list held the circle before its name landed, so the head counted it as known and never re-read
  // the list when the name arrived. A row marked `unnamed` (circleSources) is not known yet.
  it('knowsNamedCircle: a held, named circle is known; a held, unnamed one is not; an absent one is not', () => {
    const list = [{ id: 'a', name: 'Relaytest' }, { id: 'b', name: 'Circle without a name', unnamed: true }];
    expect(knowsNamedCircle(list, 'a')).toBe(true);
    expect(knowsNamedCircle(list, 'b')).toBe(false);
    expect(knowsNamedCircle(list, 'c')).toBe(false);
    expect(knowsNamedCircle(null, 'a')).toBe(false);
  });
  it('its change re-reads the list first, so the name that landed paints', async () => {
    const src = source(); const order = [];
    let list = [{ id: 'b', name: 'Circle without a name', unnamed: true }];
    const subscribe = watchCircleChanges({ onCircleChanged: src.on, knows: (cid) => knowsNamedCircle(list, cid), refresh: async () => { order.push('refresh'); list = [{ id: 'b', name: 'Relaytest' }]; } });
    subscribe((cid) => order.push(`heard:${cid}:${list[0].name}`));
    src.fire('b'); await tick(); await tick();
    expect(order).toEqual(['refresh', 'heard:b:Relaytest']);
  });
});
