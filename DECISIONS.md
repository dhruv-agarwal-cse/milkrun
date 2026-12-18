# Unattended decisions

- M0: Work on `milkrun/overnight-build`, never push main. Use Node's native TypeScript loader and SQLite to match Omega's Node floor. Core 1.5.0 includes the provider and installs memory itself. Default to a $2 nightly ceiling and Sonnet 4.6.
- M2: Omega runs deterministic tool dispatch in normal jobs; only smoke scripts may make live model calls. SQLite ledger completion wins over an indeterminate Omega journal record: keep the durable run ID, check the effect, and allocate a new tool/epoch only for retries. [Sonnet rates](https://platform.claude.com/docs/en/models/sonnet-4-6/overview) are explicit because Omega refuses unpriced calls.
- M3: Keep the compiler and test runner out of the runtime queue; use the patched nanoid 5.1.16 baseline. Disposable git fixtures live inside `.milkrun/` and never share Git history with this repo.
