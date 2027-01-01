/**
 * basis — vitest config.  Per-test-file environment selection:
 * DOM-adapter + smoke tests use happy-dom; pure-logic suites stay in
 * the default node environment (faster).
 */
import { defineConfig } from 'vitest/config';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// The files that boot REAL agents, relays and sockets: the `boot-serial` project (below) runs them one at a time, the
// `parallel` project runs everything else. ONE list, included by the first and excluded by the second, so a file can
// never fall between the two (a pattern added to one side only used to be enough to drop a file from CI);
// lint-basis-test-split checks that every test file is in exactly one project.
export const BOOT_SERIAL = [
  'test/app*.test.js',
  'test/**/*.relay.*(repro.)test.js',
  'test/**/*RealReceive*.test.js',
  'test/**/*ThreeDevice*.test.js',
  'test/v2/circleAddressAnnounce.relay.test.js',
  'test/v2/circleChatReliableSend.integration.test.js',
  'test/reachabilityOracleAdoption.test.js',
];

// Rung 1 of the verification ladder (`npx vitest related <files> --run`) runs the parallel project only. The
// boot-serial walks take tens of seconds up to ten minutes each and go red under a loaded machine; CI runs every one
// of them (the "basis serial i/N" jobs, scripts/ci-affected.mjs), and rung 2 is the one walk a change
// crosses, run by name (`npx vitest run test/<walk>.relay.test.js`). A related run that names a `--project`, or runs
// with BASIS_SERIAL=1, keeps both projects.
export function relatedRunSkipsSerial(argv = process.argv.slice(2), env = process.env) {
  const command = argv.find((a) => !a.startsWith('-'));
  return command === 'related' && !argv.some((a) => a.startsWith('--project')) && !env.BASIS_SERIAL;
}
const SKIP_SERIAL = relatedRunSkipsSerial();
// vitest loads this file twice in one run; the note is said once
if (SKIP_SERIAL && !process.env.BASIS_SERIAL_SKIP_SAID) {
  process.env.BASIS_SERIAL_SKIP_SAID = '1';
  console.warn('basis: this related run skips the boot-serial project (the relay walks): CI runs them; run one by name, or set BASIS_SERIAL=1');
}

export default defineConfig({
  resolve: {
    alias: {
      // The web-smoke boot transitively reaches the RN-only async-storage leaf
      // (pod-client dynamic-imports it); vite can't resolve the RN package in
      // node. Alias it to an in-memory stub so the smoke test loads.
      '@react-native-async-storage/async-storage': path.resolve(__dirname, 'test/stubs/asyncStorage.js'),
      // @onderling/core's barrel eagerly re-exports MqttTransport (an optional runtime transport) whose
      // `import('mqtt')` vite can't pre-resolve when mqtt isn't installed → any suite reaching the barrel
      // (web-smoke, circleFolio.dom, …) fails to LOAD. Stub it; no test uses a live MQTT connection.
      mqtt: path.resolve(__dirname, 'test/stubs/mqtt.js'),
    },
  },
  test: {
    // Per-file env via @vitest/environment directive at the top of each test file that needs DOM.
    environment: 'node',
    // The wire register's shape check at the one wire call, for every test file (test/support/wireShapeCheck.setup.js),
    // and the roster window's refusal of a read asked from inside its own run (test/support/rosterReentryCheck.setup.js).
    setupFiles: ['./test/support/wireShapeCheck.setup.js', './test/support/rosterReentryCheck.setup.js'],
    // ── The flakiness fix: a regression must be distinguishable from noise ────────────────────────────────────────
    // One test failed per full run, a DIFFERENT one each time, every one passing in isolation — so a
    // red run carried no information. The relay package went fully serial at 283 tests; this suite is
    // ~4,900, so the cure is scoped: the files that boot REAL agents/relays/sockets run in one SERIAL
    // project; everything else keeps full parallelism.
    //
    // NB the root deliberately declares NO `include`: with `extends: true` vitest CONCATENATES array
    // fields, so a root include would leak into both projects and every file would run twice — which is
    // exactly what happened on this config's first run (9,848 tests ≈ 2× the suite). Each project owns
    // its globs COMPLETELY. The Playwright exclusion (`test-browser/**`) therefore lives in both.
    projects: [
      {
        extends: true,
        test: {
          name: 'boot-serial',
          include: BOOT_SERIAL,
          exclude: ['test-browser/**', 'node_modules/**'],
          // ONE FILE AT A TIME comes from the run, not from here: vitest 3.2.4 reads `fileParallelism` from the root
          // config only (a `fileParallelism: false` on this project did nothing; CI ran three files at once until
          // 2027-01-01). The CI jobs pass `--no-file-parallelism` (scripts/ci-affected.mjs SUITES), checked by
          // scripts/basis-serial-one-at-a-time.test.mjs; a run of both projects at once still mixes them.
          // Booting a real agent (vaults, identities, a transport) takes seconds, and these files run
          // while the parallel project loads the machine. vitest's 5s default then fails a test AT ITS
          // BOOT LINE — a red that carries no information and passes when run alone (four seen in the
          // week of 2026-08-22). Nothing loses the ability to fail: every walk bounds its own waits with
          // `until(..., {timeout})`, and each `it` still carries its own explicit budget where it needs one.
          testTimeout: 30_000,
          hookTimeout: 30_000,
        },
      },
      {
        extends: true,
        test: {
          name: 'parallel',
          include: ['test/**/*.{test,spec}.?(c|m)[jt]s?(x)'],
          // 62 files in THIS project boot a real agent or relay too (measured 2026-09-03), and under load
          // vitest's 5s default fails them at their boot line — a red that carries no information and passes
          // alone (one different file per full run; eleven false reds in one loaded run on 09-03). Same
          // reasoning as boot-serial below: nothing loses the ability to fail, because every wait is bounded
          // by its own `until(..., {timeout})` budget. What this buys is that a red run MEANS something.
          testTimeout: 30_000,
          hookTimeout: 30_000,
          exclude: ['test-browser/**', 'node_modules/**'].concat(BOOT_SERIAL),
        },
      },
    ].filter((p) => !(SKIP_SERIAL && p.test.name === 'boot-serial')),
  },
});
