/**
 * ONE list of pod providers. It lives in `@onderling/oidc-session` (`src/issuers.js`, pure data). The phone's package
 * `@onderling/oidc-session-rn` keeps a mirror ON PURPOSE (importing the Node package would pull its Node-only auth
 * dependency into the phone's bundle), so the two are held to AGREE here, entry by entry, every field: a label changed
 * in one is red. Nothing else may keep its own list: the web had a third copy in `src/web/podAuth.js` that had already
 * drifted (another field name, another spelling of a provider), and the browser now reads the package's file.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { KNOWN_ISSUERS as NODE_LIST } from '@onderling/oidc-session/issuers';
import { KNOWN_ISSUERS as PHONE_LIST } from '@onderling/oidc-session-rn';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APPS = path.join(HERE, '../../..');

function sourcesUnder(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist' || name === 'build' || name === 'android' || name === 'ios' || name.startsWith('.')) continue;
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) out.push(...sourcesUnder(p));
    else if (/\.(m?js|jsx)$/.test(name) && !/\.test\.|\.spec\./.test(name) && !p.includes(`${path.sep}test`)) out.push(p);
  }
  return out;
}

describe('one list of pod providers', () => {
  it('the phone package mirrors the canonical list exactly, every entry, every field', () => {
    expect(PHONE_LIST).toEqual(NODE_LIST);
  });

  it('no app source keeps a list of its own (two or more provider addresses in one file)', () => {
    const urls = NODE_LIST.map((i) => i.url);
    const own = sourcesUnder(APPS)
      .map((f) => ({ f, n: urls.filter((u) => readFileSync(f, 'utf8').includes(u)).length }))
      .filter((x) => x.n >= 2)
      .map((x) => path.relative(APPS, x.f));
    expect(own, 'import KNOWN_ISSUERS from @onderling/oidc-session/issuers (or -rn on the phone) instead').toEqual([]);
  });
});
