# AGENTS.md — Milkrun (working name)

> Overnight crew that turns a pile of dependency updates into **verdicts you can trust by morning**.
> Built for WeMakeDevs Night Shift (closes Wed 23 Dec 2026, 11:59 PM IST).
> **Build window is ~36 hours (Sat 19 – Sun 20 Dec). Build only the MUST list in §0 until it all works.**

## 0. Scope
**MUST (Saturday):** Foreman + ledger + resume, Scout, Fitter (with Tirion headless), Inspector
(tests + SonarQube gate), Clerk (verdicts + Morning Report). npm/TypeScript target repos only.
Reader and fork-only draft analysis PRs are required. Coverage-based verdict rules and report design are deferred.

## 1. The problem (why this exists)
- Teams get dozens of bot dependency PRs a week and end up rubber-stamping them ("CI passed, merge").
- One bad merge makes developers distrust every later bot PR, so updates pile up for months.
- Major bumps break builds; tools that "fix breaking changes" just create *more* PRs to review.
- Milkrun's job is to **reduce review load**, not add to it: every update gets a verdict with evidence.

## 2. Hard rules (hackathon qualification — never break these)
1. **Tirion is the main build tool.** All code in this repo is written through Tirion sessions.
2. **Agents run on Omega** (`@future-agi/omega-core`, TypeScript, Node.js >= 22.18). No other agent runtime.
3. **SonarQube Cloud quality gate must pass on `main` at all times.** Before marking any task done:
   run tests, run lint, check SonarQube issues (SonarQube MCP server or Web API), fix new issues.
   Commit Sonar fixes separately: `fix(sonar): <rule key> <short description>`.
4. **Agents never wait for a human.** No interactive approvals during a run. Uncertainty becomes a
   `HOLD` verdict in the morning report, never a question.
5. **Pull-the-plug safe.** `kill -9` at any moment, restart with `npm start`, and the crew resumes from
   the last saved step with zero repeated completed work (see §5).

## 3. Crew (Omega roles and handoffs)
| Role | Does | Hands off to |
|---|---|---|
| **Foreman** | Owns the ledger, schedules jobs, enforces budget, resumes after crash | everyone |
| **Scout** | Lists outdated deps AND open bot update PRs (Dependabot/Renovate), especially ones failing CI, per target repo; ranks by risk (major/minor/patch, CVE, call-site count) | Reader / Fitter |
| **Reader** | Pulls release notes/changelog between versions; extracts breaking changes; maps them to call sites in our code (reachability) | Fitter or Clerk (if unaffected) |
| **Fitter** | In a fresh git worktree: bumps version, installs, builds; if broken, calls **Tirion headless** to migrate call sites | Inspector |
| **Inspector** | Runs tests 3x, pushes a verified milkrun branch to the developer’s fork only, opens/reuses a draft PR and polls its commit-specific SonarCloud gate for up to 20 minutes. Any NEW SonarQube issue introduced by the fix goes back to Fitter → Tirion (max 2 loops) before a verdict | Clerk (or back to Fitter) |
| **Clerk** | Assigns a rule-based verdict, comments once on the fork draft with evidence, writes the Morning Report | — |

### Verdicts
- **SHIP** — tests green 3/3, quality gate passed, no new issues. Majors require Reader to establish no impact or a successful migration.
- **HOLD** — needs a human; state exactly why (e.g. "behaviour change in `parseDate`, call sites not covered by tests").
- **SKIP** — not worth doing now (e.g. peer deps not ready for this major); state when to retry.

Rule *(stretch)*: **uncovered call sites can never be SHIP.** CI passing is not proof when tests don't touch the change.

## 4. Tirion inside the product (Fitter)
```
tirion --prompt "<migration task + breaking-change notes + file list>" \
  --format result-json --timeout 900 --prompt-permission-mode fail-on-ask --max-model-requests 12 --no-subagents
```
- Run with cwd = the job's worktree. Restrict to files listed by Reader. Only tracked non-test sources in `src/` may change. Record result JSON and diff stats. Use normal Tirion login. No proposal replay. On interruption restore only the validated job worktree to its pre-repair checkpoint before retrying. Live Tirion checks run from Terminal, never nested in a build session.
- If Tirion fails or times out: verdict HOLD with the reason. Never retry more than 2 times per job.

## 5. Durability (pull-the-plug design)
- **Ledger** (SQLite, `.milkrun/ledger.db`) is the source of truth: one row per job
  (repo, dep, from, to) with state `queued → read → fitted → inspected → reported` and per-step attempt ids.
- Keep the **same Omega runId** for the same job across restarts; use Omega durable runs + tool journal.
- Omega gotcha: a tool call that started but never recorded success is treated as indeterminate and
  fails the run. So on boot the Foreman runs a **reconciler**: for each step `started` but not `done`,
  check the real-world effect (branch exists? PR exists? scan finished?), then mark done or retry
  under a new attempt id.
- Every external effect is **idempotent and checkable**: deterministic branch names
  `milkrun/<dep>-<from>-to-<to>`, check-before-create for PRs/comments, idempotency keys on writes.
- Log resume explicitly: `RESUMED job 4 at step inspect; skipped 3 completed jobs`.

## 5b. Models and cost
- **Tirion** (build-time and Fitter at night): signed in with the developer's ChatGPT subscription;
  an Anthropic API key is the fallback if subscription limits are hit.
- **Omega agents**: Anthropic API key from `.env` (`ANTHROPIC_API_KEY`), model id set in `milkrun.config.ts`.
- Keep LLM calls few and small: npm, git, tests and the scanner are plain code (tools), not LLM work.
  Omega Reader summarises changelogs and Clerk writes prose from facts. Only `decide()` assigns verdicts. Log `cost_usd` per call. Default budget: $5/night; finish the current job and report when exhausted.

## 6. Safety
- Only write to `milkrun/*` branches on repos listed in `milkrun.config.ts`. Never push to the default
  branch, never merge, never force-push, never delete branches it didn't create.
- Authenticate with `gh` CLI. Targets must be configured fork clones under `~/Developer/milkrun-targets/`. Upstreams are read-only; never merge. Fixture jobs never publish and cannot SHIP.
- Hard USD budget per night via Omega budgets; stop cleanly and report when hit.

## 7. Run log (judges read this)
- Hackathon rule: the run log lives in the **`runs/`** folder of this repo, with timestamps.
- JSONL at `runs/run-<date>.jsonl`: `ts, role, job, step, event, detail, cost_usd`.
- Plus a human-readable `runs/run-<date>.md` timeline. Must show 6+ hours unattended.

## 8. Morning Report (product's face — also competes for "Best Morning Report")
- Outputs: `reports/<date>.html` (designed) + `reports/<date>.md` (posted as a GitHub issue/discussion).
- Order: what you can merge now (one line each) → what needs you and why → what went wrong
  last night (honest, specific) → cost and time per role → tonight's plan.
- Design direction: **<FILL IN after Dhruv picks: broadsheet / shift logbook / receipt>**.
  Use `ui-ux-pro-max` search script for typography pairing, palette, contrast and chart rules;
  persist to `design-system/milkrun/MASTER.md`. Banned: purple gradients, glassmorphism cards,
  emoji headers, sparkle "AI" icons, generic SaaS dashboard grid.

## 9. Code standards
- TypeScript strict, ESM, small modules (`src/roles/*`, `src/ledger/*`, `src/tools/*`, `src/report/*`).
- Tests with vitest; every role has a unit test with a fake repo fixture.
- No dead code, no commented-out code, no secrets. Functions under ~40 lines where possible.
- Scope for the hackathon: **npm/TypeScript repos only.** Python is post-hackathon.

## 10. Definition of done (every task)
1. Tests pass. 2. Lint passes. 3. No new SonarQube issues; gate green on main.
4. Ledger + log updated if behaviour changed. 5. README updated if usage changed.
