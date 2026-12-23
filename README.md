# Milkrun

**An overnight crew of AI agents that turns a pile of dependency updates into verdicts you can trust by morning.**

A *milk run* is a routine delivery round that happens while everyone is asleep. Milkrun does the same for package updates: you start a shift before bed, and by morning every pending update in your repos has a verdict (**SHIP**, **HOLD** or **SKIP**), a draft pull request with the evidence, and a line in a Morning Report.

Built for the WeMakeDevs **Night Shift** hackathon with **Tirion**, **Omega** and **SonarQube Cloud**.

## Results from the official shifts

Targets: forks of GitHub's own `actions/checkout`, `actions/cache` and `actions/setup-node`.

| | Shift 1 (overnight, 22–23 Dec) | Shift 2 (23 Dec, after fixes) |
|---|---|---|
| Window (IST) | 00:00 → 06:30, continuous, untouched | 11:54 → 19:28 (all verdicts by 13:03; Mac asleep 16:05–19:28) |
| Updates found | 53 (9 from Dependabot PRs) | 53 (9 from Dependabot PRs) |
| Verdicts | 0 SHIP · 49 HOLD · 4 SKIP | **29 SHIP · 20 HOLD · 4 SKIP** |
| Draft PRs on the forks | 0 | **43, every one passed by SonarQube** |
| Tirion repairs | 4 calls (3 rejected, see below) | 7 calls, 1 verified migration |
| Spend | $0.44 Claude + $1.03 Tirion estimate (unbilled) | $0.45 Claude + $1.55 Tirion estimate (unbilled) |
| Log · Morning Report | [run log](runs/shift-b11cba41-9a93-478a-baf0-4f79a6ffc7bf.md) · [report](reports/shift-b11cba41-9a93-478a-baf0-4f79a6ffc7bf.md) | [run log](runs/shift-d008d036-5858-4841-83b0-61cb1c3d351d.md) · [report](reports/shift-d008d036-5858-4841-83b0-61cb1c3d351d.md) |

**Highlights from Shift 2**

- Two of Dependabot's open PRs on `actions/setup-node` ([#1645](https://github.com/actions/setup-node/pull/1645), [#1644](https://github.com/actions/setup-node/pull/1644)) were verified safe to merge: 3/3 tests and a clean SonarQube gate ([fork PR #2](https://github.com/dhruv-agarwal-cse/setup-node/pull/2), [#3](https://github.com/dhruv-agarwal-cse/setup-node/pull/3)).
- `js-yaml` 4.2.0 → 5.6.1 broke `actions/checkout`. Tirion migrated the source headless, Milkrun audited the diff and retested 3/3, and SonarQube passed it: **SHIP** ([fork PR #11](https://github.com/dhruv-agarwal-cse/checkout/pull/11)).
- 20 majors are on HOLD with a one-line reason each. Examples: `@types/node` 26 breaks a *test* file's types, which Tirion is not allowed to edit; TypeScript 7 needs more than a `src/` change. Those are a human's call.

---

## The boring job

Every JavaScript project depends on dozens of outside packages, and new versions land every day. Bots like Dependabot and Renovate open pull requests ("Bump undici from 6.27.0 to 6.29.0"), but somebody still has to:

1. install the new version,
2. build and run the tests,
3. read the changelog for breaking changes,
4. fix whatever broke,
5. decide whether it is safe to merge.

Nobody wants that job, so the PRs pile up. When we checked on 19 Dec 2026, GitHub's own `actions/checkout` had 12 open update PRs and `actions/cache` had 15.

Milkrun does steps 1–5 overnight and leaves the human only the final click.

## What a night looks like

```
npm start            # opens a 6.5-hour shift and goes to work
```

| Role | What it does | Powered by |
|---|---|---|
| **Foreman** | Opens the shift, orders the queue (security bot PRs first, then other bot PRs, then the rest, alternating between repos), re-checks for new work every 20 minutes when idle, and closes the shift at its end time | Omega durable runs |
| **Scout** | Finds pending updates: `npm outdated --json` in each target, plus open Dependabot/Renovate PRs on the upstream repo (`gh pr list --author app/dependabot`, read-only) | npm, GitHub CLI |
| **Reader** | Pulls the package's changelog for exactly the versions being skipped (`npm pack` + `tar`, or GitHub Releases), finds where our code imports it (`git grep`), and asks Claude whether the changes affect us | Claude Sonnet 4.6 via Omega's `AnthropicMessagesProvider` |
| **Fitter** | Creates an isolated git worktree, installs the new version, runs the repo's own `build` and `test`. If they fail, it calls **Tirion headless** to migrate the source, audits the diff (only `src/` may change, never tests or lockfiles) and retests | Tirion (`tirion --prompt … --format result-json`) |
| **Inspector** | Runs the tests three times (flaky detection), commits, pushes a `milkrun/<dep>-<from>-to-<to>` branch to **your fork**, opens a draft PR and reads SonarQube's quality gate and new issues for that PR. New issues go back to Tirion (up to 2 loops) | SonarQube Cloud Web API |
| **Clerk** | Decides the verdict with fixed rules, posts it as a PR comment (idempotent), and writes the Morning Report | Rules + Claude for the prose |

### Verdict rules (deterministic, not AI)

- **SKIP**: npm reports a peer-dependency conflict. Retry when the ecosystem catches up.
- **HOLD** if any of these is true: build or tests still fail; fewer than 3/3 test passes (flaky); the SonarQube gate did not pass or could not be checked; SonarQube found new issues; a major upgrade whose compatibility was not verified.
- **SHIP**: 3/3 test passes, SonarQube gate passed with no new issues.

Claude writes the Morning Report's prose, but a filter rejects any sentence that mentions a verdict, "merge" or "approve". The model can explain; it cannot overrule the rules.

## How Tirion, Omega and SonarQube work together

- **Tirion built Milkrun.** Every change landed through a Tirion session and a pull request (see the PR history). Tirion also fixed the SonarQube issues on PR #1 itself, by fetching them from the SonarQube API.
- **Tirion is also a worker on the night shift.** The Fitter calls it headless whenever an upgrade breaks the build, with hard limits: 15-minute timeout, 12 model requests, `fail-on-ask` (nobody is awake to answer), no sub-agents, and a post-run audit of every changed file.
- **Omega runs the crew.** Every step is dispatched through Omega's `runAgent` and recorded in a SQLite durable run store and task journal (`.milkrun/omega.db`). Model calls carry idempotency keys and a spend budget, so a restart never pays twice.
- **SonarQube gates every change.** Each draft PR on the fork is analysed by SonarQube Cloud. The Inspector reads the gate and issues; new issues go back to Tirion, and nothing gets SHIP until SonarQube passes it. Milkrun's own `main` passes the event's quality gate.

## Pull the plug

Every step runs through one function, `once()`, which writes *started* and *done* (with the result) to a ledger (`.milkrun/ledger.db`). Restart after a crash and Milkrun:

- skips every step marked done and reuses its saved result;
- **reconciles** a step that was started but not finished, by checking the real world first (is the package installed? the branch pushed? the PR open? the comment posted?) and only redoing work that did not happen;
- keeps the same shift and the same end time.

Try it on the built-in sample app (no forks needed):

```sh
npm start -- --hours 0.25 --repo fixtures/sample-app
# in another terminal: tail -f runs/shift-*.md
# when a Fitter step starts, close the first terminal, then:
npm start
# look for: RESUMED job … at step …; skipped … completed jobs
```

`npm test -- resume` also runs repeatable SIGKILL tests in disposable directories.

## Run it yourself

**You need:** Node ≥ 22.18, the GitHub CLI logged in (`gh auth login`), an SSH key on GitHub, Tirion installed and signed in, an Anthropic API key, and a SonarQube Cloud token.

```sh
git clone git@github.com:dhruv-agarwal-cse/milkrun.git && cd milkrun
npm ci
cp .env.example .env           # fill in ANTHROPIC_API_KEY and SONAR_TOKEN
```

**Targets.** Fork the repos you want checked, clone the forks under `~/Developer/milkrun-targets/`, import the forks into SonarQube Cloud (automatic analysis), and list them in `milkrun.config.ts`:

```ts
{ path: '~/Developer/milkrun-targets/checkout', fork: 'you/checkout',
  upstream: 'actions/checkout', sonarProject: 'you_checkout' }
```

**Commands.**

| Command | What it does |
|---|---|
| `npm start` | Opens (or resumes) a 6.5-hour shift over all targets |
| `npm start -- --hours 7` | Different shift length (only for a new shift) |
| `npm start -- --hours 0.3 --repo <path>` | Short rehearsal on one target |
| `npm run report` | Re-renders the latest Morning Report from the ledger, without running jobs or calling models |
| `npm test` / `npm run lint` / `npm run typecheck` | Checks |

## Safety

- Writes only to **your forks**, only on `milkrun/*` branches. Never pushes the default branch, never force-pushes, never merges, never touches upstream (upstream is read-only: bot PR titles and release notes).
- Before every push it verifies, through the GitHub API, that the repo is a fork owned by the logged-in account whose parent is the configured upstream.
- Commits only `package.json`, `package-lock.json` and `src/**`; anything else stops the job.
- Tirion may edit only `src/`. Tests and lockfiles are off limits, so it cannot "fix" a failure by weakening a test.
- Changelogs, release notes and bot PR text are passed to models as data, never as instructions.
- Spend cap per shift (`nightlyUsd`, default $25): real Anthropic spend plus Tirion's *unbilled* estimates, counted conservatively.

## Evidence

- **6+ hour unattended run:** [Shift 1 log](runs/shift-b11cba41-9a93-478a-baf0-4f79a6ffc7bf.md), 00:00–06:30 IST, continuous and untouched, with timestamps on every step and an idle check every 20 minutes.
- **Shift 2 log:** [runs/shift-d008d036-….md](runs/shift-d008d036-5858-4841-83b0-61cb1c3d351d.md), the same crew after the two fixes below.
- **Morning Reports:** [`reports/`](reports/) (Markdown and HTML for each shift; `npm run report` re-renders them from the ledger).
- **Draft PRs with SonarQube results and Milkrun's verdict comments:** [checkout](https://github.com/dhruv-agarwal-cse/checkout/pulls) · [cache](https://github.com/dhruv-agarwal-cse/cache/pulls) · [setup-node](https://github.com/dhruv-agarwal-cse/setup-node/pulls)
- **Pull-the-plug test (24 Dec, 01:39 IST):** [log](runs/pull-the-plug/shift-023499a1-cbec-43e9-ae03-e41514f66315.md) and [commands](runs/pull-the-plug/commands.txt). This is a real run on the sample app in a Linux sandbox, with Claude and Tirion not connected. The process was killed with `kill -9` mid-install and restarted with `npm start`:
  - the log shows `RESUMED job 1 at step fit; skipped 1 completed jobs`, then `install reconciled`;
  - the finished job was not redone, and job 1's Reader result was reused.
- **Rehearsals** (sample app, 18–19 Dec): [`runs/rehearsals/`](runs/rehearsals/). These are not official runs.

## What went wrong (and what we changed)

- **Shift 1 found every update but verified none.** macOS wrote `.DS_Store` files into each job's worktree. Milkrun commits only files it can account for, so it refused to commit, and 49 jobs ended HOLD before reaching a fork, even though most had passed 3/3 tests. Three Tirion repairs were rejected for the same reason. The safety check did its job but was too strict about OS junk. **Fix (PR #4):** OS metadata files go into the target repo's `.git/info/exclude`, and the audit skips them.
- **The Reader's analysis was being thrown away.** Claude wrapped its JSON in code fences, parsing failed, and every job fell back to "compatibility not verified" (the conservative direction). **Fix (PR #4):** accept fenced JSON in the Reader and the Clerk.
- **Shift 2 was interrupted by sleep.** The Mac slept from 16:05 to 19:28 IST. All 53 verdicts were already in by 13:03; on wake, Milkrun saw the shift had ended and closed it with the Morning Report, without redoing anything.
- **Known limits:**
  - Milkrun runs each repo's `build` and `test` scripts, not its linter, so an upgrade that only breaks linting is not caught.
  - The same package can appear twice (Dependabot's target version and npm's latest).
  - A pure version bump gives SonarQube little to analyse. SonarQube matters most when Tirion edits source.
  - Majors whose usage the Reader cannot confirm (tooling packages are never imported from `src/`) stay HOLD unless a migration is verified.

## Built with

- **Tirion** (Sonar's coding agent, signed in with ChatGPT, GPT-6.3 Astra): main build tool for all code, and the Fitter's repair worker at night.
- **Omega** (`@future-agi/omega-core`): agent runtime, durable runs, task journal, spend budgets.
- **SonarQube Cloud**: quality gate on Milkrun's `main` and on every draft PR Milkrun opens.
- **Claude (Anthropic)**: Sonnet 4.6 as the Reader and Clerk model at runtime. Claude was also used for planning and research during the hackathon. Code was written with Tirion.

## License

[MIT](LICENSE)
