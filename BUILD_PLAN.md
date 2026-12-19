# BUILD_PLAN.md — overnight unattended build (for Tirion)

Read `AGENTS.md` first. It is the source of truth for what Milkrun is.
The developer is **asleep**. Nobody will answer questions tonight. Work through the milestones below in order.

## Ground rules (apply to every step)
1. **Never ask questions.** When unsure, pick the simplest option that fits AGENTS.md, write one line about it in
   `DECISIONS.md`, and continue.
2. **Verify APIs against installed code, never from memory.** Omega is `@future-agi/omega*` **v1.5.x**: read the
   READMEs, `.d.ts` types and docs inside `node_modules/@future-agi/`. For Tirion run `tirion --help` to confirm flags.
   Do not invent functions or flags.
3. **Stay inside this folder.** Do not touch `~/.ssh`, global config, or any other repo. Never print, log or commit
   the contents of `.env`. Never run any command that mentions `.env` — `.gitignore` already excludes it.
   Before every commit run `git status` and check the staged paths. Never chain more than three commands with `&&`.
4. **After each milestone:** `npm run typecheck`, `npm run lint` and `npm test` must pass → commit with a
   conventional message (`feat:`, `fix:`, `test:`, `chore:`) → `git push`.
5. **Blocked after 3 honest attempts?** Write it to `BLOCKERS.md` (what you tried, the exact error), put the part behind
   an interface with a stub, and move to the next milestone.
6. **Keep `PROGRESS.md` current** after every milestone, in plain English: done / not done / what's next /
   how to run it. The developer reads this first in the morning.
7. **Code quality:** TypeScript strict, ESM, small files, no dead or commented-out code, no secrets.
   SonarQube will scan everything you write.
8. **Real model calls only in smoke scripts**, and run each smoke script at most twice tonight.
   Unit tests must use mocks or fakes — no network.

## Milestones

### M0 — Scaffold
- `npm init`, TypeScript strict (ESM), vitest, eslint. Scripts: `build`, `start`, `test`, `lint`, `typecheck`.
- `"engines": { "node": ">=22.18" }`. Install the Omega packages the installed docs say are needed.
- `.env.example` with `ANTHROPIC_API_KEY=`, `SONAR_TOKEN=`, `SONAR_ORG=` (GitHub access comes from the `gh` CLI login).
- `milkrun.config.ts`: target repos (empty list for now), model id for Omega agents, nightly USD budget, max Tirion
  calls per job (default 2).
- **Done when:** one trivial test passes and all scripts run.

### M1 — Ledger, run log and resume (most important milestone)
- SQLite ledger at `.milkrun/ledger.db`: `jobs` (repo, dep, from, to, state, verdict) and `steps`
  (job, step, attempt_id, state `started|done|failed`, result JSON, timestamps).
- Run log writer: `runs/run-<date>.jsonl` and `runs/run-<date>.md` (see AGENTS.md §7).
- Foreman loop: take the next unfinished job, run its steps in order, mark `started` then `done`, skip anything `done`.
- Reconciler on boot (AGENTS.md §5): for each step `started` but not `done`, check the real effect, then mark done
  or retry under a new attempt id. Log `RESUMED job <n> at step <s>; skipped <k> completed jobs`.
- **Integration test:** spawn a child process running 3 dummy jobs, `SIGKILL` it mid-step, restart it, and assert
  that finished steps were not re-run and the log has a `RESUMED` line.
- **Done when:** that test passes 5 runs in a row.

### M2 — Omega wiring
- Run the crew through Omega using the APIs you verified in `node_modules`. Use Omega durable runs and keep the same
  runId per job across restarts.
- If Omega's durability conflicts with our ledger, the ledger wins; record why in `DECISIONS.md`.
- Unit tests use Omega's testing stand-ins or mocks. Add `npm run smoke:omega`: ONE real call with the Anthropic key.

### M3 — Fixture repo
- Create `fixtures/sample-app`: a tiny npm + TypeScript project with vitest tests and three outdated dependencies:
  (a) a safe patch/minor bump, (b) a major bump whose breaking API change this code actually uses
  (verify the breaking change from the package's own changelog), (c) one more realistic case of your choice.
- Add a helper that copies the fixture to a temp folder and `git init`s it for each test run.

### M4 — Scout and Fitter
- **Scout:** `npm outdated --json` in the target repo → jobs in the ledger, ranked by risk (major > minor > patch).
- **Fitter:** one git worktree per job on branch `milkrun/<dep>-<from>-to-<to>` → `npm install <dep>@<to>` → build
  and test. If it fails, call Tirion headless (flags confirmed via `tirion --help`; expected: `--prompt`,
  `--format result-json`, `--timeout`, `--prompt-permission-mode fail-on-ask`) with the failing output and the
  package's changelog notes, then re-test. Store Tirion's result JSON in the ledger. Respect the per-job call limit.
- Unit tests mock the Tirion process. Add `npm run smoke:tirion` that runs one real Tirion fix against the fixture.

### M5 — Inspector and Clerk (end-to-end)
- **Inspector:** run tests 3 times. SonarQube behind an interface with two implementations: real (SonarQube Cloud
  Web API using `SONAR_TOKEN`) and fake (tests, or when `SONAR_TOKEN` is missing → verdict can never be SHIP and the
  report says "quality gate not checked"). New SonarQube issues from a fix go back to Fitter, max 2 loops.
- **Clerk:** verdict rules from AGENTS.md §3. Write `reports/<date>.md` and a plain, readable `reports/<date>.html`
  (design comes later).
- **Done when:** `npm start -- --repo fixtures/sample-app` runs end-to-end, produces verdicts and a report, and a
  kill + restart mid-run resumes correctly.

### M6 — README (only if M0–M5 are done)
- What Milkrun does, architecture (roles and handoffs), how to run, how to do the pull-the-plug test.

## Not tonight
Reader/changelog reachability, the coverage rule, report design polish, Python support, PRs to real repos.
