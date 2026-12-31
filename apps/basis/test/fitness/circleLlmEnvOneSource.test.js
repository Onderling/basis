/**
 * FITNESS — the circle bot's model route has one source (apps/basis/src/v2/circleLlmEnv.js) that web and the phone
 * both read. Each shell reads its own build variables, named literally (a bundler inlines only those), and hands ALL
 * of them, raw, to circleLlmEnv; no shell keeps a default, a fallback or a timeout of its own. The two had drifted:
 * the timeout was 90 s on web and 120 s on the phone (ledger L2183).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CIRCLE_LLM_ENV_NAMES } from '../../src/v2/circleLlmEnv.js';

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

const SHELLS = [
  { name: 'web (circleApp.js)', src: read('../../web/v2/circleApp.js'), prefix: 'import.meta.env?.VITE_CIRCLE_' },
  { name: 'phone (circleLlmEnv.js)', src: read('../../../basis-mobile/src/screens/v2/circleLlmEnv.js'), prefix: 'process.env.EXPO_PUBLIC_CIRCLE_' },
];

/** The argument text of the shell's one `circleLlmEnv({ … })` call, to its closing `})`. */
function call(src) {
  const at = src.indexOf('circleLlmEnv({');
  return at < 0 ? null : src.slice(at, src.indexOf('});', at) + 3);
}

describe('FITNESS — the circle bot\'s model route: one source, both shells', () => {
  for (const { name, src, prefix } of SHELLS) {
    it(`${name} hands every variable, raw, to the shared circleLlmEnv`, () => {
      const c = call(src);
      expect(c, `${name} does not read its route through circleLlmEnv`).not.toBeNull();
      for (const v of CIRCLE_LLM_ENV_NAMES) {
        expect(c, `${name} does not hand ${v}`).toMatch(new RegExp(`\\b${v}: [^\\n]*${prefix.replace(/[.?]/g, '\\$&')}${v}\\b`));
      }
    });

    it(`${name} reads none of those variables outside the call, so it keeps no default of its own`, () => {
      const outside = src.replace(call(src) ?? '', '');
      const names = [...outside.matchAll(/\b(?:VITE|EXPO_PUBLIC)_CIRCLE_((?:LLM|EMBED|BOT)_\w+)/g)].map((m) => m[1]);
      expect(names.filter((n) => CIRCLE_LLM_ENV_NAMES.includes(n))).toEqual([]);
    });
  }
});

// Where each shell builds the circle bot's policy. The phone did scope the bot's tool list by the circle's apps (else
// the build's CIRCLE_LLM_APPS) and web did not, so web offered every app's ops (ledger L2183).
const POLICY_SITES = [
  { name: 'web (circleApp.js)', src: read('../../web/v2/circleApp.js') },
  { name: 'phone (CircleDetailScreen.js)', src: read('../../../basis-mobile/src/screens/v2/CircleDetailScreen.js') },
];

describe('FITNESS — the circle bot\'s llmTool and app scope: one decision, both shells', () => {
  for (const { name, src } of POLICY_SITES) {
    it(`${name} takes the bot's policy from the shared circleBotPolicy`, () => {
      expect(src).toMatch(/circleBotPolicy\(/);
      expect(src).toMatch(/import \{[^}]*\bcircleBotPolicy\b[^}]*\} from '[^']*\/src\/v2\/circleLlmEnv\.js'/);
    });

    it(`${name} decides neither fallback itself (no own reading of CIRCLE_LLM_APPS or of a stored llmTool)`, () => {
      expect(src).not.toMatch(/CIRCLE_LLM_APPS\.length/);
      expect(src).not.toMatch(/typeof raw\.llmTool === 'string'/);
    });
  }
});
