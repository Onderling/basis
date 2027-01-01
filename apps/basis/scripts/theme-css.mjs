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
import { CHAT_LINE_LOOK, SETTINGS_SEARCH_LOOK, PERSONA_CARD_LOOK, SHORT_CHOICE_LOOK, PAGE_HEADER_LOOK, FOLD_LOOK, TAB_HEAD_LOOK } from '../src/v2/uiParts.js';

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
// a radius token's CSS name (md is the plain --radius circle.css has always used)
const RADIUS_VAR = { sm: '--radius-sm', md: '--radius', lg: '--radius-lg', pill: '--radius-pill' };
const each = (obj, fn) => Object.entries(obj).map(([k, v]) => fn(k, v)).join('\n');
const staticVars = `
  --radius-sm: ${r.sm}px;
  --radius:    ${r.md}px;
  --radius-lg: ${r.lg}px;
  --radius-pill: ${r.pill}px;

${each(THEME.space, (k, v) => `  --space-${k}: ${v}px;`)}

  /* the type scale (theme.js type, leading, weight): a letter size is changed there, once */
${each(THEME.type, (k, v) => `  --type-${k}: ${v}px;`)}
${each(THEME.leading, (k, v) => `  --leading-${k}: ${v};`)}
${each(THEME.weight, (k, v) => `  --weight-${k}: ${v};`)}
${each(THEME.box, (k, v) => `  --box-${k}: ${v}px;`)}
${each(THEME.width, (k, v) => `  --width-${k}: ${v}px;`)}

  --font-serif: ${f.serif};
  --font-sans:  ${f.sans};
  --font-mono:  ${f.mono};`;

// A part look (src/v2/uiParts.js) names theme tokens; on web each value becomes a custom property pointing at that
// token, so the look is edited in ONE place for both shells. The key says which family a value is from.
const FAMILY = {
  radius: (v) => RADIUS_VAR[v],
  space: (v) => `--space-${v}`, type: (v) => `--type-${v}`, leading: (v) => `--leading-${v}`,
  weight: (v) => `--weight-${v}`, box: (v) => `--box-${v}`, color: (v) => NAME[v],
};
const KEY_FAMILY = {
  radius: 'radius', padY: 'space', padX: 'space', gap: 'space', between: 'space',
  size: 'type', textSize: 'type', kindSize: 'type', leading: 'leading', weight: 'weight', nameWeight: 'weight',
  box: 'box', fg: 'color', bg: 'color', mineBg: 'color', otherBg: 'color', otherBorder: 'color', kindFg: 'color', ring: 'color', border: 'color', unsetFg: 'color', onBorder: 'color',
};
const kebab = (s) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
function lookVars(prefix, look) {
  const out = [];
  for (const [part, vals] of Object.entries(look)) {
    for (const [k, v] of Object.entries(vals)) {
      const name = `--${prefix}-${kebab(part)}-${kebab(k)}`;
      const fam = KEY_FAMILY[k];
      if (fam) {
        const target = FAMILY[fam](v);
        if (!target) throw new Error(`theme-css: ${prefix}.${part}.${k} names "${v}", no ${fam} token`);
        out.push(`  ${name}: var(${target});`);
      } else if (k.endsWith('Pct')) out.push(`  ${name.replace(/-pct$/, '')}: ${v}%;`);
      else if (typeof v === 'string') out.push(`  ${name}: "${v}";`);
      else if (typeof v === 'number') out.push(`  ${name}: ${v}px;`);
    }
  }
  return out.join('\n');
}
const partVars = `
  /* a line in a circle's chat (CHAT_LINE_LOOK, src/v2/uiParts.js) */
${lookVars('chat', CHAT_LINE_LOOK)}

  /* "Find a setting": its field, its no-match line, the found row's mark (SETTINGS_SEARCH_LOOK, src/v2/uiParts.js) */
${lookVars('settings-search', SETTINGS_SEARCH_LOOK)}


  /* the person's own editor as ordinary cards (PERSONA_CARD_LOOK, src/v2/uiParts.js) */
${lookVars('persona', PERSONA_CARD_LOOK)}

  /* the short choice: equal parts in one outline, the chosen one filled (SHORT_CHOICE_LOOK, src/v2/uiParts.js) */
${lookVars('pick', { box: SHORT_CHOICE_LOOK.box, one: SHORT_CHOICE_LOOK.one, on: SHORT_CHOICE_LOOK.on, off: SHORT_CHOICE_LOOK.off })}

  /* the page header: the way back above the title (PAGE_HEADER_LOOK, src/v2/uiParts.js) */
${lookVars('page-header', PAGE_HEADER_LOOK)}
  /* a fold: rows behind one line that opens them (FOLD_LOOK, src/v2/uiParts.js) */
${lookVars('fold', FOLD_LOOK)}
  /* the tab head: every tab's top line, on the persona and settings buttons' line (TAB_HEAD_LOOK, src/v2/uiParts.js) */
${lookVars('tab-head', TAB_HEAD_LOOK)}`;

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
${partVars}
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
  font-size: var(--type-body);
  line-height: var(--leading-body);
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
