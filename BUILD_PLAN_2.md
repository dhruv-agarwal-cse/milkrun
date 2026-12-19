# BUILD_PLAN_2.md — Saturday build session (Tirion)

Read `AGENTS.md`, `PROGRESS.md`, `BLOCKERS.md`, `DECISIONS.md` first.
Where this file conflicts with AGENTS.md or BUILD_PLAN.md, **this file wins**. Update AGENTS.md to match as you go.
Ground rules 1–7 of BUILD_PLAN.md still apply. Ground rule 8 is **replaced** by §0 below.

## 0. Why this session exists (corrections to last night)
1. **The agents must be real AI agents.** Last night's rule 8 ("real model calls only in smoke scripts") was meant
   for the build night only. In real runs, Reader and Clerk call a real model through Omega (`runAgent` with the
   Anthropic provider, model from `milkrun.config.ts`), under the nightly USD budget. Unit tests still use mocks.
2. **Tirion must really fix code.** Remove the replay path: delete `runs/date-fns-proposal.json`, `replay()` and
   `applyImport()` in `src/tools/proposal.ts`, and every call to them. Tirion edits the job's worktree directly;
   Milkrun's build, tests and SonarQube gate are the safety net, not regex matching of Tirion's text.
3. **SonarQube must really gate each upgrade**, through pull-request analysis on the developer's GitHub forks (§M9).
4. **Do NOT run Tirion live inside this session.** Tirion-inside-Tirion fails on sandbox permissions
   ("Operation not permitted" on `~/.tirion`). Write the code and mocked tests; list the exact Terminal commands the
   developer must run in `PROGRESS.md` under "Needs a Terminal check".

## Milestones (in order; commit + push after each, same rules as before)

### M7 — Real Tirion repair in Fitter
- Production path: `tirion --prompt <task> --format result-json --timeout 900 --prompt-permission-mode fail-on-ask
  --max-model-requests 12 --no-subagents`, cwd = job worktree, using the developer's **normal Tirion login**
  (no HOME / TIRION_HOME / settings overrides — those stay only in `smoke:tirion`).
- Prompt includes: dep, from → to, the failing build/test output, Reader's breaking-change notes (M8), the list of
  files it may edit (`src/**` minus tests), and: no installs, no network, no commits, no edits to tests or lockfiles.
- After Tirion returns: record its result JSON and `git diff --stat` in the ledger, reject the attempt if it touched
  test files, lockfiles or anything outside `src/`, then re-run build + test.
- Interrupted Tirion call on restart: reconciler resets the worktree (`git checkout -- . && git clean -fd` inside the
  job worktree only) and retries under a new attempt id, within `maxTirionCalls`.

### M8 — Real AI agents in Omega: Reader and Clerk
- **Reader** (new step before Fitter): gets the changelog / release notes between `from` and `to` (packaged
  `CHANGELOG.md`, else `gh api repos/<owner>/<repo>/releases`), plus `grep` results for how this repo imports and
  calls the package. Model returns JSON (validate it): `{ breakingChanges: string[], affectsUs: boolean,
  callSites: string[], notes: string }`. Fitter passes this to Tirion.
- **Clerk**: verdicts stay rule-based in `decide()` — the model can never turn HOLD into SHIP. The model writes the
  Morning Report prose from ledger facts only: what to merge, what needs a human and why, what went wrong
  (honest, specific), cost and time per role, tonight's plan. Short, plain, a little fun.
- Update `decide()`: a major upgrade can be SHIP only if tests pass 3/3, the gate passed, and Reader says
  `affectsUs: false` or Tirion's migration passed.
- Each model call goes through Omega with its role name, is journaled in the durable run, and logs `cost_usd`.
  Raise `nightlyUsd` to 5. When the budget is hit, finish the current job, write the report, stop cleanly.

### M9 — SonarQube gate via draft PRs on forks
- Target config in `milkrun.config.ts`: `targets: [{ path, fork: "owner/repo", upstream: "owner/repo",
  sonarProject: "key" }]`. Targets are local clones under `~/Developer/milkrun-targets/`.
- For each fitted job: push branch `milkrun/<dep>-<from>-to-<to>` to the fork, open a **draft PR** on the fork
  (`gh pr create --draft --repo <fork> --base <default branch>`) whose body is the evidence so far.
  Idempotent: reuse an existing PR for the same head branch.
- Inspector polls SonarQube Cloud (token from `SONAR_TOKEN`) until the PR analysis exists (timeout 20 min):
  `api/qualitygates/project_status?projectKey=<key>&pullRequest=<n>` and
  `api/issues/search?componentKeys=<key>&pullRequest=<n>&resolved=false`.
- New issues → back to Fitter/Tirion with the issue list (max 2 loops), push again, re-check.
- Clerk posts the verdict + evidence as a PR comment (idempotent). **Never merge, never push to a default branch,
  never touch upstream repos.**
- Fixture target (no fork) keeps the fake Sonar → never SHIP, report says why.

### M10 — Scout reads real bot PRs
- Besides `npm outdated --json`, read the upstream's open Dependabot/Renovate PRs:
  `gh pr list --repo <upstream> --author app/dependabot --state open --json number,title,headRefName,url`
  (and `app/renovate`). Parse dep/from/to from titles; mark the job's source as the upstream PR URL so the report
  can say "upstream PR #123 — verified safe to merge".
- Deduplicate with `npm outdated` results. Order: majors first, then security, then the rest.

### M11 — README and tidy-up
- README: the problem (bot-PR fatigue), what Milkrun does, crew roles and handoffs, how Tirion/Omega/SonarQube are
  used, setup, `npm start`, the pull-the-plug test, safety rules, and a sample morning report.
- `PROGRESS.md`: what's done, plus the "Needs a Terminal check" list with exact commands.

## Not in this session
Report visual design (separate session), Python targets, coverage rule, auto-merge.
