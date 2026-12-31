# The verification ladder — which check runs when, from a keystroke to `live`

> **Status:** locked 2026-09-18. Project-wide convention. Set the day the browser suite stopped running on
> every pull request: it took 45 minutes on its slowest shard, ran three times per change (the feature PR,
> the release PR, the merge), and the enrol of the first personal box waited an hour on bytes that had
> already been tested. The ladder below says what is checked *where*, so nobody waits on a rung that has
> already been climbed — and nothing ships without the top rung.

## The rungs

Each rung is cheaper than the next and runs earlier. A change climbs them in order; a red rung is fixed
before the next is started.

| # | Rung | What it checks | Who runs it, when | Time |
|---|---|---|---|---|
| 0 | **The one test** | the test you wrote red-first for the thing you are changing (a unit test, a relay walk, one browser spec) | you, while working — every edit | seconds to 2 min |
| 1 | **The affected tests + the guards** | the tests your change reaches (`npx vitest related <changed files> --run` in the package; in `apps/basis` that run skips the `boot-serial` project, the relay walks and other real boots, which CI runs every time and rung 2 runs by name, see below), ALWAYS with the tests that read source as text, which `related` cannot follow: the package's `test/fitness` folder, every `*Parity.test.js`, every test tagged `@reads-source` (`git grep -l @reads-source -- '*.test.*'` in the package; `lint-source-reading-tests` keeps an untagged one red), and at the root the guards' self-tests (`lint-*.test.mjs`, run by `npm run guards`), then `npm run guards` at the root. The WHOLE package suite (`npx vitest run`) only when the change touches a shared table or register, a package's exports, the kernel (`packages/core`) or a rail; otherwise rung 3 is the whole-suite run | you, before pushing | 1–8 min |
| 2 | **The cheapest real thing** | the change on a REAL composition: the relay walks in `apps/basis/test/*.relay.test.js` (real agents over a real relay), one browser spec (`npx playwright test test-browser/<spec>.spec.js`), a headless browser against the published app, a throwaway profile against the real box | you, when the change touches a shell, a transport, or the box — before opening the PR | 1–10 min |
| 3 | **The gate** (CI) | the guards, every package suite, the live-pod tier, the e2e journeys — on the commit the merge queue will land | GitHub, in the merge queue and on every push to `development`/`live`. A pull request's own run into `development` is an early signal: the guards, doc lint and lockfile check always, and only the suites, live-pod tier and journeys its changed files reach through the workspace's imports (`scripts/ci-affected.mjs`); a script under `scripts/` counts by who runs it (only the guards: nothing more; a suite that imports it: that suite); everything when it touches the workflows, root files, lockfiles, `deploy/` or a script another CI job runs, or when the lookup fails | ~8 min |
| 4 | **The tail** (CI) | the browser suite, eight shards — the only thing that tests a **shell composition** | GitHub, on a pull request into `development` (unless every changed file is on the skip list in `scripts/browser-skip.mjs`, or the change cannot reach `apps/basis`: `scripts/ci-affected.mjs`), after a merge to `development` or `live`, or by hand (`workflow_dispatch`) — never in the merge queue | 10–20 min |
| 5 | **The release check** | that `development`'s head has a completed post-merge run with every job green, the tail included | `npm run release:check`, before the release PR | seconds |
| 6 | **The release** | `development → live` (a PR, merged on rung 5's verdict), a tag, **the merge back into `development` — also a PR** (see below), the box's own health gate (the wire smoke) and rollback, `publish:web`'s verify of `version.json`, the web app on its own origin (`deploy/DEPLOY-RUNBOOK.md`, "The web app is served from its own origin") | the person releasing | minutes; the box follows within five |

**The rule in one line:** rungs 0–2 before the PR, rung 3 gates the merge, rung 4 gates the *release*,
rung 5 says whether rung 4 passed on the bytes about to ship.

**A PR's own run is an early signal, the merge queue is the gate (2026-12-24).** GitHub's free plan runs 20 jobs at once
and one full run is about 34, so every PR running everything twice (its own run, then the queue's) let about one run
through at a time. A pull request into `development` now runs only what its change can reach; a suite it skips still
runs in the queue, so a miss (a file read with `fs`, an import built from a template string) costs a red queue run,
never a red trunk. `tests passed` lets a job be skipped only where `scripts/ci-affected.mjs` said so; red or cancelled
is red everywhere.

**Never start `test.yml` by hand for a pull request (2026-12-05, restated 2026-12-29).** Since 2026-12-05 a PR's own
run carries the browser shards, so a `gh workflow run test.yml --ref <branch>` runs everything a second time and takes
the same 20 job slots the merge queue needs. On 2026-12-29 four such runs held the queue for over an hour ("nothing
merged for 128 min"). A PR with no run of its own is usually in conflict with `development` (GitHub starts no run on a
dirty PR): merge `development` into it and push, which starts the run. The queueing script
(`approve-and-queue.sh`) waits for that run and never starts one.

**Rung 1 since 2026-11-25 (Frits, after the first retro on where the time goes):** the whole suite ran 471 times in two
weeks before a push (14.6 hours). It now runs locally only for the changes named in the row; a red that rung 1 missed
and rung 3 caught adds a line to the list below, so the same miss is caught locally the next time. If more than about
one in ten skipped runs turns out red in CI after two weeks, the whole suite comes back to rung 1.

- 2026-11-26, from the first two weeks measured (the retro's follow-up): of 100 red whole-suite runs the first form of
  this rung would have missed 24; 11 of them were tests that read source as text outside `test/fitness` (the Parity
  tests in `apps/basis-mobile`, the guards' self-tests). Those are in the row above since this date.
- 2026-12-31: in `apps/basis` a related run skips the `boot-serial` project (`apps/basis/vitest.config.js`): the relay
  walks took most of rung 1 (one walk alone 40 minutes under load). Measured on `src/core/agent/realAgent.js`: 40 min
  27 s for 555 files before, 5 min 6 s for 318 files after. CI runs both projects unchanged; `lint-basis-test-split`
  keeps every test file in exactly one project and every project in a CI job. A change that crosses a walk's seam
  still runs that walk by name (rung 2); `BASIS_SERIAL=1` keeps the walks in a related run.

**Reading a red suite:** run a package's suite as `node scripts/suite.mjs <package dir> [vitest args]`
from the repo root. It prints every failing file, its failing tests and the first line of each failure, after the
count. Read those files and run them alone; never rerun the whole suite on a count alone (the retro counted 29 of 134
red suites rerun that way). With `SUITE_LOG=<file>` each run appends one JSON line, for the next retro's miss count.

**One by-hand step before a release: the walks that need the public network.** Every browser in the suite is launched
hermetic (no host but this machine), so a walk that rides the public NKN network (`walk-transports.spec.js`: which
transport carries, the relay going away or dying mid-conversation) is skipped in CI and in a plain local run. Before a
release, the person releasing runs it once with the network open, and the result goes in the release notes:

```
cd apps/basis && PEER_TEST_PUBLIC_NETWORK=1 PEER_TEST_RELAY=ws://127.0.0.1:8797 npx playwright test --project=relay walk-transports
```

### The merge back, since branch protection (2026-09-23)

`development` and `live` both carry branch protection: eighteen required checks, and **no direct pushes**. The
release chain used to end with a `git push origin development` to bring the merge commit back; that push is now
refused, and the failure lands *after* `live` has moved and the web is published — the worst moment to discover
a step no longer works. So the last step is a PR like every other:

```
release:check → PR development→live → merge → tag → PR live→development → publish:web → probe
```

**A change that stops reading data a box holds** is declared beside the thing that breaks, as `<thing>.data-break.json`
(`what`, `since`, `wayBack`). While `live` does not have it, the release PR must name the HOLD on the box and the
`RESET` tag; `release:check` prints the two lines and the order.

The merge-back PR carries no changes of its own (it is the release merge commit travelling home), so its gate is
a formality — but it is the gate, and skipping it leaves `live` ahead of `development`, which makes the next
release's diff a lie. Protection does not enforce admins, so a person can override in a genuine emergency;
an agent session cannot and should not.

## When to take the quick route and when the full one

- **A change inside one package with a unit test** (a fold rule, a parser, a projection): rungs 0, 1, then the
  PR. Rung 2 only if the package is a transport, a store or a ceremony — anything a shell composes.
- **A change to how a shell composes things** (`circleApp.js`, the mobile screens, `device-runner.mjs`, the
  transports' connect order, a persisted store): rung 2 is not optional. Run the one browser spec or relay
  walk that crosses the seam you touched; if none exists, write it — that is the red-first test for this
  class. Two of the three defects found on 2026-09-18 (the enrol ghost, the relay waiting on NKN) were
  exactly this class and were found by rung 2 in minutes; no unit test could see them.
- **A change to the box or the deploy files** (`deploy/`, a role, the Dockerfile): rung 2 is a throwaway
  profile against the real box (the rehearsal script's shape: enrol, walk, wipe) — the box's health gate
  is the last net, not the first.
- **A change to an admission or gate path** (the bot's inbox door, `botUsers`, the gates, `checkInbound`, the identity
  link): rung 2 is the `*-box` browser specs (`test-browser/*-box.spec.js`, about six minutes for all of them), run
  locally before the merge and named in the PR. Before 2026-12-05 the browser tail did not run on pull requests, so a
  door that started refusing what these specs send showed only after the merge — on 2026-10-09 an unsigned-admission
  refusal left eight of them red on the trunk for half a day and stopped a release. The PR's own run carries the
  shards now, but running them locally first is still faster than a red PR run.
- **A change to a wizard step or a flow the browser helpers drive** (a step added, reordered or given a required field
  — the create and join wizards, which `createCircleViaWizard` and the peer harness walk through): rung 2 is the browser
  specs that drive that wizard (for create: `journeys.spec.js` pairing and `walk-persona-contacts.spec.js`), run
  locally and named in the PR. Same reason as above: the same day a required "your name" field on the create
  wizard's first step left every shard red, because the shared helper stopped on a Next that never enabled.
- **Never** run the whole browser suite locally (an hour) — that is what the tail is for, after the merge.
  Run the spec you need.
- **A merge does not wait for the tail.** A red tail on `development` is a red trunk: it blocks the next
  release, and fixing it is the next thing anyone does — not a note for later.

## Trying before shipping

Trying a change on a phone should not require shipping it. Today the ways are rung 2's (a browser spec
drives the real web app; a throwaway profile drives the real box). The planned next step is a **dev box**
on `BOX_BRANCH=development` serving its own web app on its own hostname — a different origin, so the
browser's profiles do not collide with the real app's — publishable from any branch with
`npm run publish:web -- basis --target dev`. The production box is never repointed between branches: under
the no-backwards-compatibility rule a `development` build may reset data, and the one box everyone uses
is the wrong place to find that out.

## Where the mechanics live

- the workflow and its two tiers: `.github/workflows/test.yml`, explained in `.github/workflows/README.md`
- the release check: `scripts/release-check.mjs` (`npm run release:check`)
- the guards aggregate: `npm run guards` (`docs/guards.md`)
- the box's own gate: `deploy/box/README.md` (the updater, the health scripts, the wire smoke)
- publishing the web app with its verify: `deploy/web/README.md`
