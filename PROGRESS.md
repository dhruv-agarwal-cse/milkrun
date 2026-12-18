# Overnight progress

- M0: npm toolchain, config and starter test ready. `npm ci`, then `npm start`; check with `npm run typecheck`, `npm run lint`, `npm test`. Pushed on `milkrun/overnight-build`. No Sonar credentials available; cloud gate unverified.
- M1: SQLite ledger, both timelines, Foreman and effect reconciliation ready. `npm test -- resume` passed five consecutive runs, each killing before and after a side effect. Next: run steps through Omega.
