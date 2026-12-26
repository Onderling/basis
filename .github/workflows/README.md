# GitHub Actions — what runs when

One workflow, `tests` (`test.yml`), in two tiers. Measured on the trunk 2026-09-18: everything but the
browser suite finishes inside 8 minutes; the browser suite took 45 minutes on its slowest shard — and it ran
on every feature PR, on the release PR, and again after each merge, the same bytes three times.

| Tier | Jobs | Runs on | Blocks |
| --- | --- | --- | --- |
| **the gate** | `guards + doc lint` · every package/app suite (the `basis` suite in three jobs, every other one in ONE `packages (n)` job, run one after another by `scripts/run-suites.mjs`) · `live-pod integration` · `e2e journeys` | every pull request · every push to `development` and `live` · by hand | merging (mark these required in branch protection — still a manual GitHub step) |
| **the tail** | `browser (shard n/8)` — the only jobs that test a SHELL COMPOSITION | a pull request into `development` (since 2026-12-05; skipped when every changed file is on the skip list in `scripts/browser-skip.mjs`) · a push to `development` or `live` (i.e. after a merge) · by hand (`workflow_dispatch`) — never in the merge queue | the next **release**, not the next merge |

Feature branches run nothing until a PR is opened (a branch per feature ends in a PR anyway), and a draft PR runs
nothing until it is marked ready: a PR stacked on another opens as a draft until its base is queued. A newer push
to a PR cancels that PR's older run; a push to `development`/`live` always runs to the end, because its
verdict is what a release reads.

**The local runner (2026-12-25).** The three `basis` suite jobs (`local: true` in `scripts/ci-affected.mjs`) run on a
self-hosted runner (label `onderling-local`) in the merge queue and on push, never for a pull request: the repository
is public. Only while the repository variable `LOCAL_RUNNER` is `on` and the runner's heartbeat
(`LOCAL_RUNNER_SEEN`, epoch seconds, written every 5 minutes) is under 15 minutes old; otherwise they run on GitHub's
runners, so a stopped machine never stalls the queue. The rule: `scripts/local-runner-ok.mjs`. Off switch:
`gh variable set LOCAL_RUNNER --body off`.

## Releasing

`live` moves only from a `development` head whose post-merge run is green, tail included:

```
npm run release:check            # ✔ live may move  /  ✖ not yet, and why (in progress · a red job · no tail)
```

Then the release PR `development → live` merges on that verdict — its own gate run is confirmation, not
the decision — and the tag follows. The box updates itself from `live` within five minutes.

## Trying a change before CI

The cheapest real thing first: the relay walks and the browser specs run locally in minutes
(`npx vitest run test/<walk>.relay.test.js`, `npx playwright test test-browser/<spec>.spec.js` in `apps/basis`),
and a headless browser against the published app catches shell-level regressions before anything is merged.
A dev box on `development` (`deploy/box`, `BOX_BRANCH=development`, serving its own web app on its own
hostname) is the planned next step for trying on a phone without shipping.

## Dated tests (`dated-tests.yml`)

A second, small workflow beside `tests`: the basis suite with the clock thirty days ahead
(`scripts/shifted-clock.mjs`), once a day, and by hand. A test that pins a
moment and asks the real clock about it expires on that moment and stops every merge; this run turns red a month
before. It is a warning, not a gate: it blocks no merge and `release:check` does not read it. When it is red, fix
the test (give it its own `now`), do not move its date.

```
CLOCK_SHIFT_DAYS=30 NODE_OPTIONS="--import $PWD/scripts/shifted-clock.mjs" npm test --prefix apps/basis
```

## Gates proven (`gates-proven.yml`)

A third workflow, once a night and by hand: every security gate on the declared list (`scripts/security-gates.mjs`)
is taken out in turn, its journey is run, and the file is put back (`scripts/prove-gates.mjs`). Each journey is run
once with every gate in first: a named test that is red before its gate is touched proves nothing after. The run is red for a
gate whose named tests did not fail with the gate out: then nothing pins that gate, and a later change can remove it
with every test green. A journey that passes with the gate in place does not show this: a second check may refuse the
same thing, or the journey may never reach the gate. Like the dated tests it is a finding to read, not a gate on a
merge: it blocks nothing and `release:check` does not read it. The table per gate is in the run's summary.

What a pull request gets is the guard `lint-security-gates`: each gate's text still stands exactly once in its file.
A PR that adds a check that refuses something hostile adds its entry to the list, and one that moves or rewords a
gate updates it; both run that one gate before the push and put the names it prints in `mustFail`:

```
node scripts/prove-gates.mjs --only <id> --names
```

The run rewrites tracked files and puts them back from memory, so it refuses to start on files with uncommitted
changes.
