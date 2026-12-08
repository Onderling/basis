/**
 * The person's OWN name is read in one place (2026-12-08). The thread header, the avatar and Mij's identity line each
 * carried their own `displayName || handle` over `pinboard.getMyProfile`, and the header's copy (display name only)
 * named a person who joined without a card "You". The rule lives in `ownNameOf` / `loadOwnName`
 * (`src/v2/personLabel.js`): a file that reads the own profile does not write its own fall-back from the card's name
 * to the handle.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

const BASE = path.resolve(__dirname, '../..');
const ROOTS = ['src', 'web', 'bin', '../basis-mobile/src'].map((r) => path.resolve(BASE, r));
const HOME = path.join('src', 'v2', 'personLabel.js');
// the own profile's entry, as the readers name it, with the card's name falling back to the handle on one line
const OWN_FALLBACK = /\b(?:entry|e|me|prof|profile|p|r)\??\.(?:entry\??\.)?displayName\s*(?:\|\||\?\?)[^;\n]*\bhandle\b/;

function* files(dir) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules') continue;
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) yield* files(p);
    else if (/\.(m?js|jsx)$/.test(name)) yield p;
  }
}

describe('fitness — the own name has one rule', () => {
  it('the pattern catches the copies this replaced', () => {
    expect(OWN_FALLBACK.test("name = p?.entry?.displayName || p?.entry?.handle || null;")).toBe(true);
    expect(OWN_FALLBACK.test("name = prof?.entry?.displayName || prof?.entry?.handle || null;")).toBe(true);
    expect(OWN_FALLBACK.test("level === 'handle' ? (e.handle ?? null) : (e.displayName ?? e.handle ?? null);")).toBe(true);
    expect(OWN_FALLBACK.test("label: c.displayName ?? c.handle ?? c.webid,")).toBe(false);   // a contact, not the own name
  });
  it('no reader of the own profile writes its own card-name-else-handle', () => {
    const hits = [];
    for (const root of ROOTS) for (const f of files(root)) {
      const rel = path.relative(BASE, f);
      if (rel === HOME) continue;
      const src = readFileSync(f, 'utf8');
      if (!src.includes('getMyProfile')) continue;
      src.split('\n').forEach((line, i) => { if (OWN_FALLBACK.test(line)) hits.push(`${rel}:${i + 1}`); });
    }
    expect(hits, 'read the own name with ownNameOf(entry) or loadOwnName({ callSkill }) from src/v2/personLabel.js').toEqual([]);
  });
});
