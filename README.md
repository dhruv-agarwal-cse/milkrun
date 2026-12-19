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

### Try the fixture

```sh
npm start -- --repo fixtures/sample-app
```

This is a **live** run. It may spend money and invoke Tirion. Milkrun copies the fixture, installs dependencies and tries the available runtime and development upgrades. The date-fns upgrade exercises a real breaking import. Check the source diff and the retest evidence, not just the agent’s exit code. All fixture verdicts are HOLD or SKIP because there is no fork analysis. A previous completed run will not repeat identical jobs; use a fresh checkout for a new demonstration.

### Configure a real target

1. Use a fork owned by the authenticated GitHub account. Clone it under `~/Developer/milkrun-targets/`, with **origin pointing to that fork**. Start from a clean, current checkout, with a lockfile and working `npm run build` and `npm test` scripts. Run `npm ci` there first.
2. Enable SonarQube Cloud pull-request analysis on the **fork** and grant your token access. Milkrun reads the analysis, it does not install a scanner or upload source itself. Ensure draft PRs and new pushes trigger analysis.
3. Replace the empty `targets` array in `milkrun.config.ts`. Example placeholders:

```ts
targets: [{
  path: '~/Developer/milkrun-targets/example',
  fork: 'YOUR_LOGIN/example',
  upstream: 'UPSTREAM_OWNER/example',
  sonarProject: 'YOUR_FORK_PROJECT_KEY',
}],
```

From Milkrun, run `npm start` for configured targets or `npm start -- --repo '~/Developer/milkrun-targets/example'` for that exact configured path. A previously initialized fixture also participates in an unfiltered restart. No targets are enabled by default.

## What happens overnight

1. **Foreman** stores jobs and step attempts in `.milkrun/ledger.db` and uses durable Omega runs and a SQLite tool journal. The same job keeps its run ID on restart.
2. **Scout** combines `npm outdated --json` for direct `dependencies` and `devDependencies` with open upstream Dependabot and Renovate PRs. It matches single-package version changes and preserves the upstream link. Major bumps precede security-marked updates, then other updates. Scout skips grouped or ambiguous bot PRs and those that only change GitHub workflows.
3. **Reader** reads the target package’s changelog or GitHub releases and searches tracked source for imports and calls. An Anthropic agent through Omega returns validated JSON describing impact, breaking changes and call sites. Missing evidence cannot clear a major.
4. **Fitter** installs the exact update on `milkrun/<dep>-<from>-to-<to>` in a dedicated worktree. After builds and tests, Milkrun restores tracked `dist/` and `lib/` output so only package manifests, the lockfile and source edits can enter job commits. A failed build or test triggers headless Tirion with diagnostics and Reader notes. It must edit actual non-test source files. Milkrun records JSON and diff stats, checks scope and reruns build and tests. The default is two calls per job, including Sonar repairs and interrupted attempts.
5. **Inspector** tests three times, checks the GitHub identity, parent, remote and default branch, and pushes only to the fork. It creates or reuses a draft PR and waits up to 20 minutes for a matching Sonar PR revision. Unresolved issues go back to Fitter for at most two rounds, within the same call limit.
6. **Clerk** uses deterministic verdict rules, adds an idempotent evidence comment on the fork draft, and uses Omega for the report prose. A model cannot override a verdict. If prose is unavailable, the facts still render.

**SHIP** needs a successful fit, 3/3 tests, a green gate and no unresolved new issues. A major also requires Reader’s no-impact finding or a verified migration. **HOLD** explains what needs a human. **SKIP** records a retry condition, such as peer compatibility. A linked upstream PR identifies the update tested; review any additional PR changes separately. There is no coverage rule or automatic merge.

## Pull the plug

`npm test -- resume` runs repeatable SIGKILL tests in disposable directories. For a manual demonstration, start a fresh fixture job in Terminal:

```sh
node src/main.ts --repo fixtures/sample-app &
pid=$!
```

Wait until `runs/run-<UTC-date>.md` shows a completed step followed by a running one, then stop **only that process** and resume:

```sh
kill -9 "$pid"
npm start
```

Look for `RESUMED job …` and confirm that completed attempts remain unchanged. The Foreman checks real effects before retrying. Interrupted repairs restore the verified job worktree to its pre-repair checkpoint and count against the call limit. Do not edit generated worktrees, run concurrent crews against a ledger, or delete `.milkrun/` to resume.

## Safety and operating limits

- Only configure trusted npm projects. Their build and test scripts execute locally. Reader sends selected source lines and release notes to the configured model; Tirion receives the failing output. Fork pushes and PR comments are visible to anyone with fork access.
- No upstream writes, default-branch pushes, force-pushes or merges. Missing or stale Sonar evidence cannot pass. A missing token does **not** disable draft publication on a configured fork.
- Omega calls use the remaining nightly USD budget (default $5), with explicit Sonnet 4.6 pricing. Update the price table before changing models. Tirion uses its own request and timeout limits; its reported spend is counted but cannot be hard-capped mid-call by Omega. On exhaustion, finish the active job and report, leaving other jobs queued.
- Inspect `runs/run-<UTC-date>.jsonl` and `.md` for role, step, event and cost. Reports are `reports/<UTC-date>.md` and `.html`. Read [PROGRESS.md](PROGRESS.md) for outstanding Terminal checks.

## Re-render the latest Morning Report

Run `npm run report` in the Milkrun checkout. It opens `.milkrun/ledger.db` read-only and rewrites `reports/<UTC-date>.md` and `.html` for the latest recorded report, using its original date, jobs and saved Clerk prose. It does not start jobs, call models, contact GitHub or require a target checkout. Older ledgers use the latest Clerk step or dated verdicts and available run logs. If no report exists, the command exits without starting a run.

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
