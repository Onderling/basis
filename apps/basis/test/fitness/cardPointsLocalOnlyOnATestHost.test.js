/**
 * A CONTACT CARD'S POINT ON THE OWN MACHINE OR NETWORK IS USED ONLY ON A TEST HOST. A card is written by its sender, so
 * a point in it that names the own machine, the router or a neighbour's box is left out unless this device rides it as
 * its own (`cardPointLeftOut`, connectionPoints.js). A test's relays are all on this machine, so the test harness and
 * the journey server boot with `cardPointsMayBeLocal`; nothing a person runs does. Read here: the default, and that no
 * shell and no build turns it on.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { cardPointLeftOut, contactRelayScope, adoptInheritedPoint, createConnectionPoints } from '../../src/v2/connectionPoints.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const read = (p) => readFileSync(path.join(root, p), 'utf8');
const SKIP = new Set(['node_modules', 'dist', 'build', 'android', 'ios', 'test', 'test-browser', 'e2e', 'coverage', '.expo', 'temp']);
function sources(dir, out = []) {
  for (const name of readdirSync(path.join(root, dir))) {
    if (SKIP.has(name)) continue;
    const rel = `${dir}/${name}`;
    const st = statSync(path.join(root, rel));
    if (st.isDirectory()) sources(rel, out);
    else if (/\.(js|mjs|jsx|ts|tsx)$/.test(name)) out.push(rel);
  }
  return out;
}
const LOCAL = 'ws://127.0.0.1:8787';

describe('a card\'s point on the own machine or network is used only on a test host', () => {
  it('the default leaves it out, in every reading of a card\'s points', async () => {
    expect(cardPointLeftOut(LOCAL)).toBe(true);
    expect(contactRelayScope({ to: 'carla', contactPoints: [LOCAL], circlesForPeer: () => [] })).toBeNull();
    const dialled = [];
    const r = await adoptInheritedPoint({ store: createConnectionPoints(), knowsRelay: false, points: [LOCAL], dial: async (u) => { dialled.push(u); return { ok: true }; }, t: (k) => k });
    expect(r.adopted, 'a device with no relay does not adopt a card\'s local point').toBeNull();
    expect(dialled, 'and does not dial it').toEqual([]);
  });

  it('no shell turns it on: the web hands its build argument, the phone and the box hand nothing', () => {
    const web = read('apps/basis/web/v2/circleApp.js');
    expect(web).toMatch(/const CARD_POINTS_MAY_BE_LOCAL = import\.meta\.env\?\.VITE_CARD_POINTS_MAY_BE_LOCAL === '1';/);
    const product = [...sources('apps/basis/src'), ...sources('apps/basis/web'), ...sources('apps/basis/bin'), ...sources('apps/basis-mobile/src'), 'apps/basis-mobile/App.js'];
    const turnsOn = /(cardPointsMayBeLocal|mayBeLocal)\s*[:=]\s*(true|\(\)\s*=>\s*true|!0|1\b)/;
    for (const file of product) {
      const src = read(file);
      expect(turnsOn.test(src), `${file} turns a card's local points on`).toBe(false);
      if (file === 'apps/basis/web/v2/circleApp.js') continue;
      expect(/CARD_POINTS_MAY_BE_LOCAL/.test(src), `${file} reads the journey server's argument`).toBe(false);
    }
    // the web shell hands the argument and nothing else
    const handed = [...web.matchAll(/cardPointsMayBeLocal:\s*([^,\n]+)/g)].map((m) => m[1].trim());
    expect(handed.length).toBeGreaterThan(0);
    expect(handed.every((v) => v === 'CARD_POINTS_MAY_BE_LOCAL')).toBe(true);
  });

  it('no build sets the argument: only the journey server\'s config names it', () => {
    const named = [];
    const look = (dir) => {
      for (const name of readdirSync(path.join(root, dir))) {
        if (name === 'node_modules' || name === '.git' || name === 'temp' || name.startsWith('wt-')) continue;
        const rel = dir === '.' ? name : `${dir}/${name}`;
        const st = statSync(path.join(root, rel));
        if (st.isDirectory()) {
          if (dir === '.' && !['.github', 'apps', 'scripts', 'deploy', 'docker'].includes(name)) continue;
          if (/^(dist|build|android|ios|coverage|\.expo|src|web|test|e2e|docs|locales|assets)$/.test(name) && dir !== '.') continue;
          look(rel);
        } else if (/(\.ya?ml|\.json|\.env.*|Dockerfile.*|\.config\.(js|mjs|ts)|\.sh)$/.test(name)) {
          let src = '';
          try { src = read(rel); } catch { continue; }
          if (src.includes('VITE_CARD_POINTS_MAY_BE_LOCAL')) named.push(rel);
        }
      }
    };
    look('.');
    expect(named).toEqual(['apps/basis/playwright.config.js']);
  });
});
