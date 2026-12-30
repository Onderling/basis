#!/usr/bin/env node
/**
 * lint-basis-test-split — the basis suite's two projects together run every test file once, and CI runs both.
 *
 * apps/basis/vitest.config.js splits the suite: `boot-serial` (the files that boot real agents and relays, the relay
 * walks) and `parallel` (everything else). A builder's rung 1 (`vitest related`) runs the parallel project only, so the
 * walks are CI-only: CI is then the one place they run, and a file that falls out of the split runs nowhere, in silence.
 *
 * Red when a test file under apps/basis/test is in no project (dropped) or in two (run twice), or when a project is not
 * named by any basis job in scripts/ci-affected.mjs (SUITES; a job with no `--project` runs all of them).
 * Fix: a pattern that moves a file to the serial walks goes in BOOT_SERIAL in the config, the one list both projects use.
 */
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const APP = 'apps/basis';
// The glob matcher vitest itself depends on (it reads these same globs with it), resolved from the installed vitest the
// guards already run with: the root declares no glob package of its own.
const picomatch = createRequire(path.join(ROOT, APP, 'node_modules/vitest/package.json'))('picomatch');
const TEST_FILE = /^test\/.*\.(?:test|spec)\.[cm]?[jt]sx?$/;

const matcher = (globs) => picomatch(globs.length ? globs : ['\0none'], { dot: true });

/** The problems with a split: [] when every file is in exactly one project and every project has a CI job. */
export function splitProblems({ files, projects, suites }) {
  const out = [];
  const ms = projects.map((p) => ({ name: p.name, inc: matcher(p.include || []), exc: matcher(p.exclude || []) }));
  for (const f of files) {
    const inProjects = ms.filter((m) => m.inc(f) && !m.exc(f)).map((m) => m.name);
    if (inProjects.length === 0) out.push(`${f} is in no project: CI never runs it`);
    else if (inProjects.length > 1) out.push(`${f} is in two projects (${inProjects.join(', ')}): it runs twice`);
  }
  const jobs = suites.filter((s) => s.dir === APP);
  const covers = (name) => jobs.some((s) => {
    const named = [...(s.args || '').matchAll(/--project[= ](\S+)/g)].map((m) => m[1]);
    return named.length === 0 || named.includes(name);
  });
  for (const p of projects) if (!covers(p.name)) out.push(`project ${p.name} has no CI job in scripts/ci-affected.mjs SUITES: CI never runs it`);
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { default: config } = await import(pathToFileURL(path.join(ROOT, APP, 'vitest.config.js')).href);
  const { SUITES } = await import(pathToFileURL(path.join(ROOT, 'scripts/ci-affected.mjs')).href);
  const projects = config.test.projects.map((p) => ({ name: p.test.name, include: p.test.include, exclude: p.test.exclude }));
  const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '--', 'test'], { cwd: path.join(ROOT, APP), encoding: 'utf8' })
    .split('\n').filter((f) => TEST_FILE.test(f));
  const bad = splitProblems({ files, projects, suites: SUITES });
  if (bad.length) {
    console.error(`✖ lint-basis-test-split: ${bad.length} problem(s) with the basis suite's split (${APP}/vitest.config.js):`);
    for (const b of bad) console.error(`  ${b}`);
    console.error('\n  Fix: put a pattern for the serial walks in BOOT_SERIAL, the one list both projects use; a new project needs a job in SUITES.');
    process.exit(1);
  }
  const counts = projects.map((p) => p.name).join(' + ');
  console.log(`lint-basis-test-split: ${files.length} basis test files, each in exactly one project (${counts}), every project a CI job`);
}
