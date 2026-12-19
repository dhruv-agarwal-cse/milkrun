# Dependency cases

- picocolors 1.1.0 → 1.1.1: patch, same `bold` call.
- date-fns 2.30.0 → 4.4.0: the published 4.4.0 package's `CHANGELOG.md` (v3 breaking changes, line 285) switches direct imports from default to named exports. `src/ticket.ts` uses the old default import from `date-fns/format`; the departure test exercises it.
- nanoid 5.1.16 → 6.x: ESM major, verify the named import and 12-character ID contract.
