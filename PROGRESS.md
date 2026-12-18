# Overnight progress

- M0: npm toolchain, config and starter test ready. `npm ci`, then `npm start`; check with `npm run typecheck`, `npm run lint`, `npm test`. Pushed on `milkrun/overnight-build`. No Sonar credentials available; cloud gate unverified.
- M1: SQLite ledger, both timelines, Foreman and effect reconciliation ready. `npm test -- resume` passed five consecutive runs, each killing before and after a side effect. 
- M2: Omega durable run, journal and mocked role dispatch pass both crash cases with stable IDs. `npm run smoke:omega` succeeded on invocation two (first refused before dispatch; one live call total). Fixture added below. Cloud gate remains NONE; see BLOCKERS.md.
- M3: the three runtime updates are documented in `fixtures/sample-app/UPGRADES.md`. From that folder run `npm ci`, `npm run build`, `npm test`. Baseline passes. 
- M4: Scout/Fitter and `npm run smoke:tirion` implemented. Both live invocations used; neither passed directly. Tirion returned the correct date-fns edit but its mutation lock blocked writing. Offline application of that recorded suggestion in the same worktree passed build and test. Do not rerun tonight. Next: Inspector, Clerk and restart demo.
