# Milkrun — Saturday handoff

**Start here:** [README](README.md) · [Decisions](DECISIONS.md) · [External checks](BLOCKERS.md). Work is on `milkrun/overnight-build`, not `main`. No target forks are preconfigured.

## Implemented

- **M7:** Fitter uses the normal Tirion login and actual worktree edits. No proposal replay. The ledger records the response, changed-file stats and bounded attempts. A checkpoint protects the dependency bump if repair is interrupted.
- **M8:** Real Omega Reader and Clerk calls in normal runs, validated impact evidence, rule-based verdicts, journaled calls and $5 nightly budget. The report falls back to recorded facts if prose is unavailable.
- **M9:** Developer-owned fork checks, draft PR creation/reuse, a 20-minute PR analysis deadline, new-issue repair and idempotent verdict comments. The fixture never publishes or SHIPs.
- **M10:** Upstream bot PR discovery, version-aware deduplication, security hints, priority ordering and report links. A bot lookup failure is reported and npm discovery continues.
- **M11:** Setup, crew handoffs, safety rules, crash test and a sample report are in README. Tidy-up tightened test-path filtering and surfaced discovery failures.

**Verified here:** strict typecheck, lint and 41 offline tests across 11 files. Tests use mocked model, Tirion, GitHub and Sonar responses, local Git worktrees and real SIGKILLs. No live Tirion invocation or target-repository writes were performed for M7–M11. Public SonarCloud returned zero issues but no green main gate (`NONE`); the build branch was not found. The live path remains unverified.

## Needs a Terminal check

Run these in an ordinary Terminal, not inside another Tirion session. Use a fresh checkout for a fresh demonstration: the previous ledger intentionally skips completed jobs. Never clear the ledger to resume. The live checks below may incur charges.

1. **Setup.** Install Node 22.18+, Git, tar, GitHub CLI and Tirion. Sign in to Tirion normally and provide `ANTHROPIC_API_KEY` and `SONAR_TOKEN` as described in README. From this checkout:

   ```sh
   npm ci
   gh auth status
   npm run typecheck
   npm run lint
   npm test
   npm run build
   ```

2. **Optional isolated checks.** `npm run smoke:omega` checks Anthropic through Omega. `npm run smoke:tirion` uses the isolated smoke profile, not the normal login. Inspect the printed worktree and retest result. Do not count these as production verification.

3. **Production fixture.** Use an unused checkout with an empty targets list. Run:

   ```sh
   npm start -- --repo fixtures/sample-app
   ```

   Verify Reader notes, an actual Tirion source edit for date-fns, successful build and retest, Inspector’s three runs and a Clerk report. The fixture should say “quality gate not checked” and never SHIP. Check `runs/` for separate Reader and Clerk model-cost events and `reports/` for both formats.

4. **Fork only.** Set `targets` in `milkrun.config.ts` as shown in README. Confirm the configured clone’s origin is your fork and SonarCloud analyzes its draft PRs. This command **pushes job branches, opens drafts and posts comments on your fork**:

   ```sh
   npm start
   ```

   Check upstream bot links, the tested SHA in the fork draft, its matching Sonar PR analysis, any repair rounds and exactly one verdict comment. Run `npm start` again to verify reuse. No upstream changes or merges should occur.

5. **Crash recovery.** Run `npm test -- resume` for disposable recovery checks. For a live kill, use the fresh-fixture sequence in README under “Pull the plug”; restart with `npm start`. Check the `RESUMED` line and unchanged completed attempts. A six-hour unattended demonstration is still outstanding.

## Previous build history

M0–M5 delivered the scaffold, ledger, dual timelines, durable Omega runs and sample project. The first crash test passed five consecutive runs. The 2026-12-18 [Markdown](reports/rehearsals/2026-12-18.md) and [HTML](reports/rehearsals/2026-12-18.html) reports record three HOLDs and an earlier offline migration; they are historical, not proof of the new live path. M11 replaces the deferred M6 README.
