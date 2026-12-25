#!/usr/bin/env node
// theme-css.mjs — generate web/v2/theme.css from the canonical tokens in
// src/v2/theme.js, so the web mirror can never drift from the shared THEME
// (the old file said "keep the values in sync" — this script IS the sync).
//
//   node scripts/theme-css.mjs           write web/v2/theme.css
//   node scripts/theme-css.mjs --check   fail if the file on disk differs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { THEME } from '../src/v2/theme.js';
import { LOOKS, DEFAULT_LOOK, LOOK_IDS, PERSON_COLOURS } from '../src/v2/looks.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'web/v2/theme.css');

// token key → CSS custom-property name (kebab, matching circle.css usage)
const NAME = {
  ink: '--ink', inkSoft: '--ink-soft', paper: '--paper', paper2: '--paper-2',
  line: '--line', accent: '--accent', accentContrast: '--accent-contrast',
  accentInk: '--accent-ink', card: '--card', meBg: '--me-bg',
  botBg: '--bot-bg', botLine: '--bot-line', consentBg: '--consent-bg',
  green: '--green', greenBg: '--green-bg', blue: '--blue', blueBg: '--blue-bg',
  amber: '--amber', amberBg: '--amber-bg', danger: '--danger', dangerBg: '--danger-bg',
  trackOff: '--track-off', white: '--white', onTint: '--on-tint', scrim: '--scrim', shadow: '--shadow',
};

// The accent is the person's own colour: the shell (and the pre-paint hook, from the cache) stamps data-colour on the
// root, which sets --person-on-light / --person-on-dark (the header avatar's colour in its two forms, src/v2/looks.js);
// without it the look's text colour stands.
function colorVars(colors, indent, mode) {
  return Object.entries(colors)
    .map(([k, v]) => {
      if (!NAME[k]) throw new Error(`theme-css: no CSS var name for color token "${k}"`);
      const value = k === 'accentInk' ? `var(--person-on-${mode}, ${v})` : v;
      return `${indent}${NAME[k]}: ${value};`;
    })
    .join('\n');
}

// One look's four blocks: light, dark by the OS, and the two explicit choices (data-theme, set by the shell).
// The standard look sits on :root; another look is the shell's data-look on the root.
function lookBlocks(id) {
  const L = LOOKS[id];
  const sel = id === DEFAULT_LOOK ? ':root' : `:root[data-look="${id}"]`;
  return `${sel} {
${colorVars(L.light, '  ', 'light')}
}
@media (prefers-color-scheme: dark) {
  ${sel} {
    color-scheme: dark;
${colorVars(L.dark, '    ', 'dark')}
  }
}
${sel}[data-theme="dark"] {
  color-scheme: dark;
${colorVars(L.dark, '  ', 'dark')}
}
${sel}[data-theme="light"] {
  color-scheme: light;
${colorVars(L.light, '  ', 'light')}
}`;
}

const r = THEME.radius, f = THEME.font;
const staticVars = `
  --radius-sm: ${r.sm}px;
  --radius:    ${r.md}px;
  --radius-lg: ${r.lg}px;

  --font-serif: ${f.serif};
  --font-sans:  ${f.sans};
  --font-mono:  ${f.mono};`;

const css = `/* basis v2 — Onderling design tokens (web).
 *
 * GENERATED from src/v2/looks.js + theme.js by scripts/theme-css.mjs — do not edit by
 * hand; edit the tokens and re-run \`node scripts/theme-css.mjs\`.
 * Component + screen styles live in web/v2/circle.css. */

:root {
  /* the browser draws its NATIVE controls (select menus, date pickers, dialogs, scrollbars) in the page's scheme —
     without this they stay light in a dark app */
  color-scheme: light dark;
${staticVars}
}

/* the looks (src/v2/looks.js): ${DEFAULT_LOOK} the standard; dark follows the OS unless data-theme overrides */
${[DEFAULT_LOOK, ...LOOK_IDS.filter((id) => id !== DEFAULT_LOOK)].map(lookBlocks).join('\n\n')}

/* the person's own colour: the accent on a light ground, and on a dark one */
${PERSON_COLOURS.map((c) => `:root[data-colour="${c.id}"] { --person-on-light: ${c.onLight}; --person-on-dark: ${c.avatar}; }`).join('\n')}

* { box-sizing: border-box; }

body {
  margin: 0;
  background: var(--paper);
  color: var(--ink);
  font-family: var(--font-sans);
  font-size: 15px;
  line-height: 1.45;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
}
`;

if (process.argv.includes('--check')) {
  const onDisk = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
  if (onDisk !== css) {
    console.error('✗ theme.css is stale — run `node scripts/theme-css.mjs`');
    process.exit(1);
  }
  console.log('✓ theme.css matches src/v2/theme.js');
} else {
  fs.writeFileSync(OUT, css);
  console.log('✓ wrote web/v2/theme.css from src/v2/theme.js');
}
