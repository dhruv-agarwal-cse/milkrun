# Milkrun

Dependency bots are good at opening pull requests. They leave reviewers to decide whether a green build is enough, whether a breaking change reaches their code, and which failed upgrades deserve attention. Milkrun tests the upgrade in a separate Git worktree and puts those decisions, with evidence, in one Morning Report.

**Nothing is merged.** Real targets produce draft analysis PRs on the developer’s forks, never on the upstream projects. The bundled fixture cannot publish or SHIP.

## Setup

Use Node.js 22.18 or newer, npm, Git, tar, GitHub CLI (`gh`) and a signed-in Tirion CLI. Start in this checkout in a normal Terminal, not inside a Tirion session.

```sh
npm ci
gh auth status
npm run typecheck
npm run lint
npm test
```

The test suite uses local Git repositories, fake model calls and mocked network responses. It does not run live Tirion. To compile the ESM output, run `npm run build`.

Provide `ANTHROPIC_API_KEY` and `SONAR_TOKEN` through the process environment or the ignored local settings file described by `.env.example`. Never commit credentials. The PR API uses project keys, not `SONAR_ORG`. GitHub operations use your existing CLI login and Git push credentials. The normal repair path uses your Tirion login, not the isolated smoke profile.

### Start a shift

`npm start` runs **6.5 hours** by default. It targets `actions/checkout`, `actions/cache` and `actions/setup-node` using the `dhruv-agarwal-cse` forks configured in `milkrun.config.ts`. Prepare the clones below first. These are live runs: they can spend money, invoke Tirion and publish fork drafts.

```sh
npm start
```

For a different duration, use `npm start -- --hours 7`. For a six-minute rehearsal on just checkout, use a fractional duration and the configured path:

```sh
npm start -- --hours 0.1 --repo ~/Developer/milkrun-targets/checkout
```

The first start saves the shift ID, selected targets and fixed end time in `.milkrun/ledger.db`. **After a crash or kill, run `npm start` again.** It resumes the open shift, including a single-target rehearsal, without extending it. A new `--hours` does not reset the clock; a conflicting `--repo` is rejected. If the deadline passed while stopped, the restart finishes the report instead of starting more work. Only a subsequent start after closure creates a new shift.

### Try the fixture

```sh
npm start -- --hours 0.1 --repo fixtures/sample-app
```

This is a **live** run. It may spend money and invoke Tirion. Milkrun copies the fixture, installs dependencies and tries the available runtime and development upgrades. The date-fns upgrade exercises a real breaking import. Check the source diff and the retest evidence, not just the agent’s exit code. All fixture verdicts are HOLD or SKIP because there is no fork analysis. A previous completed run will not repeat identical jobs; use a fresh checkout for a new demonstration.

### Configure a real target

1. Use a fork owned by the authenticated GitHub account. Clone it under `~/Developer/milkrun-targets/`, with **origin pointing to that fork**. Start from a clean, current checkout, with a lockfile and working `npm run build` and `npm test` scripts. Run `npm ci` there first.
2. Enable SonarQube Cloud pull-request analysis on the **fork** and grant your token access. Milkrun reads the analysis, it does not install a scanner or upload source itself. Ensure draft PRs and new pushes trigger analysis.
3. For the supplied configuration, the clone directories are `checkout`, `cache` and `setup-node` under `~/Developer/milkrun-targets/`. Each Sonar project key is `dhruv-agarwal-cse_<directory>`. For your own forks, update the paths, fork owners and project keys in `milkrun.config.ts`. The fixture is opt-in and never joins a new unfiltered shift.

## What happens overnight

1. **Foreman** stores jobs and step attempts in `.milkrun/ledger.db` and uses durable Omega runs and a SQLite tool journal. The same job keeps its run ID on restart.
2. **Scout** combines `npm outdated --json` for direct `dependencies` and `devDependencies` with open upstream Dependabot and Renovate PRs. It matches single-package version changes and preserves the upstream link. Foreman alternates repositories within each priority tier: security bot PRs, other bot PRs, then npm patches, minors and majors. Scout skips grouped, ambiguous and workflow-only PRs. A package with missing or non-stable version evidence is logged and skipped without discarding the rest of the scan.
3. **Reader** reads the target package’s changelog or GitHub releases and searches tracked source for imports and calls. An Anthropic agent through Omega returns validated JSON describing impact, breaking changes and call sites. Missing evidence cannot clear a major.
4. **Fitter** installs the exact update on `milkrun/<dep>-<from>-to-<to>` in a dedicated worktree. After builds and tests, Milkrun restores tracked `dist/` and `lib/` output so only package manifests, the lockfile and source edits can enter job commits. A failed build or test triggers headless Tirion with diagnostics and Reader notes. It must edit actual non-test source files. Milkrun records JSON and diff stats, checks scope and reruns build and tests. The default is two calls per job, including Sonar repairs and interrupted attempts.
5. **Inspector** tests three times, checks the GitHub identity, parent, remote and default branch, and pushes only to the fork. It creates or reuses a draft PR and waits up to 20 minutes for a matching Sonar PR revision. Unresolved issues go back to Fitter for at most two rounds, within the same call limit.
6. **Clerk** uses deterministic verdict rules, adds an idempotent evidence comment on the fork draft, and uses Omega for the report prose. A model cannot override a verdict. If prose is unavailable, the facts still render.

When the queue empties, Foreman logs an idle check and waits 20 minutes or until the deadline, whichever comes first. Each wake before the deadline checks npm and upstream bot PRs again without duplicating jobs. Inspector rechecks pending draft gates against the tested revision, and Clerk posts a new comment only if the verdict changes. At the deadline no new job starts. The active job stops at its next saved step, and the Morning Report lists untouched and partially completed work separately from verdicts.

**SHIP** needs a successful fit, 3/3 tests, a green gate and no unresolved new issues. A major also requires Reader’s no-impact finding or a verified migration. **HOLD** explains what needs a human. **SKIP** records a retry condition, such as peer compatibility. A linked upstream PR identifies the update tested; review any additional PR changes separately. There is no coverage rule or automatic merge.

## Pull the plug

`npm test -- resume` runs repeatable SIGKILL tests in disposable directories. For a manual demonstration, start a fresh fixture job in Terminal:

```sh
node src/main.ts --hours 0.1 --repo fixtures/sample-app &
pid=$!
```

Wait until `runs/shift-<shift id>.md` shows a completed step followed by a running one, then stop **only that process** and resume:

```sh
kill -9 "$pid"
npm start
```

Look for `RESUMED job …` and confirm that completed attempts remain unchanged. The Foreman checks real effects before retrying. Interrupted repairs restore the verified job worktree to its pre-repair checkpoint and count against the call limit. Do not edit generated worktrees, run concurrent crews against a ledger, or delete `.milkrun/` to resume.

## Safety and operating limits

- Only configure trusted npm projects. Their build and test scripts execute locally. Reader sends selected source lines and release notes to the configured model; Tirion receives the failing output. Fork pushes and PR comments are visible to anyone with fork access.
- No upstream writes, default-branch pushes, force-pushes or merges. Missing or stale Sonar evidence cannot pass. A missing token does **not** disable draft publication on a configured fork.
- The **$25 shift cap** counts actual Anthropic API spend plus Tirion’s estimated cost. Under the ChatGPT plan, Tirion’s estimates count toward the cap but are not billed. All targets and restarts share the same budget, even across UTC midnight. If the budget runs out, Milkrun ends the shift early after finishing the active job and writing the Morning Report. Remaining jobs stay queued.
- Omega limits model calls to the remaining budget using Sonnet 4.6 pricing. Update the price table before changing models. Tirion has its own request and timeout limits; Omega cannot stop a Tirion call mid-run.
- Inspect `runs/shift-<shift id>.jsonl` and `.md` for role, step, event and cost. Reports are `reports/shift-<shift id>.md` and `.html`. Read [PROGRESS.md](PROGRESS.md) for outstanding Terminal checks.

## Re-render the latest Morning Report

Run `npm run report` in the Milkrun checkout. It opens `.milkrun/ledger.db` read-only and rewrites `reports/shift-<shift id>.md` and `.html` for the latest shift. A closed shift uses its saved jobs, accounting and Clerk prose; an open shift shows the evidence so far. It does not start jobs, call models, contact GitHub or require a target checkout. Older ledgers use the latest Clerk step or dated verdicts and available run logs. If no report exists, the command exits without starting a run.

## Rehearsals

The December 18 and 19, 2026 [run logs](runs/rehearsals/) and [Morning Reports](reports/rehearsals/) are **rehearsals, not the official run**. They record fixture checks and are kept separate from new run output.

## Sample Morning Report

Illustrative excerpt, not a live fork result:

> **Ready to merge** — None.
>
> **Needs review** — HOLD: date-fns 2.30.0 → 4.4.0. Migration retested, 3/3 passed; quality gate not checked because the fixture has no fork.
>
> **What went wrong** — The old default import broke. The new named import built successfully.
>
> **Time and cost** — Reader: 2.4 s, $0.01. Fitter: 35 s, $0.08.
>
> **Tonight** — Verify the upgrade on a configured fork before considering it for merge.
