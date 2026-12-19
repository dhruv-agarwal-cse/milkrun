# Unattended decisions

- M10: Parse single-package bot titles; infer omitted versions from the installed package or lockfile and a matching latest version. Ignore stale, grouped or ambiguous updates. Treat title/branch security markers as hints, not verified advisories. A SHIP verifies the tested upgrade, not arbitrary extra upstream PR changes.

- M9: Never assume origin is safe. Verify the authenticated fork owner, parent, push URL and default branch; reuse the fork-local head. Reject stale Sonar results by checking the PR commit against the tested SHA. Fixture runs have no publication adapter.

- M8: Missing or malformed release evidence cannot clear a major. Use deterministic report sections when prose is invalid, interrupted or over budget. Never retry a paid call whose outcome is indeterminate.

- M7 supersedes the previous night’s replay policy. Checkpoint the installed bump locally before Tirion, so a scoped cleanup cannot undo installation. Count every started call against the job limit. A no-op cannot count as migration.

- M0: Work on `milkrun/overnight-build`, never push main. Use Node's native TypeScript loader and SQLite to match Omega's Node floor. Core 1.5.0 includes the provider and installs memory itself. Default to a $2 nightly ceiling and Sonnet 4.6.
- M2: Omega runs deterministic tool dispatch in normal jobs; only smoke scripts may make live model calls. SQLite ledger completion wins over an indeterminate Omega journal record: keep the durable run ID, check the effect, and allocate a new tool/epoch only for retries. [Sonnet rates](https://platform.claude.com/docs/en/models/sonnet-4-6/overview) are explicit because Omega refuses unpriced calls.
- M3: Keep the compiler and test runner out of the runtime queue; use the patched nanoid 5.1.16 baseline. Disposable git fixtures live inside `.milkrun/` and never share Git history with this repo.
- M4: Scope discovery to stable direct runtime packages. No real PR or model activity during normal runs. A local saved proposal may authorize only a compiler-confirmed default-to-named import change; no model prose or commands are executed. Without matching evidence, hold the job. Live smoke uses a workspace-local Tirion home and the Anthropic fallback.
- M5: Only the built-in fixture replays the recorded suggestion in `runs/date-fns-proposal.json`. Other targets must be explicitly listed, isolated repositories under this workspace. Unknown major compatibility is HOLD, even with passing tests.
- M5: Use read-only SonarCloud APIs for existing branch analyses. Match clean worktree HEAD and analysis ID, reject stale evidence, and never send source. Explicitly map target paths to Cloud project keys in `sonarProjects`. Local job commits never get pushed. Report dates and log dates are UTC.
