# External checks

## M7–M11

- Live Tirion, configured fork writes, PR scanning and paid Reader/Clerk runs require the developer’s Terminal check. No targets ship preconfigured. See PROGRESS.md for the sequence.
- Public SonarCloud recheck: main gate `NONE`; build branch `not found`. The issues API returned zero unresolved issues, which is not a green gate. No six-hour unattended run is claimed.

## Previous build only (superseded)

- SonarQube Cloud: the public issues query for `dhruv-agarwal-cse_milkrun` returned `total: 0`, but both main and default project status returned `{"projectStatus":{"status":"NONE","conditions":[],"periods":[]}}`. The branches API lists only main at dc11455. No analysis for this build branch, no verified green gate. No scanner credentials configured. Do not treat zero issues on main as a pass for this code. The branch gate returned `Component 'dhruv-agarwal-cse_milkrun' on branch 'milkrun/overnight-build' not found`.
- M4: Smoke #1: `tool error: could not create ~/.tirion/workspaces/1-982bee659cb5e91a7394ca8520ef4833, where Tirion keeps its files: Operation not permitted (os error 1)`. #2 used a local home; the agent reported `Operation not permitted (os error 1)` opening the workspace mutation lease. Retest: `src/ticket.ts(1,8): error TS2613` (no default export). At the two-smoke ceiling. Verified the returned change separately offline using the new constrained import adapter; build and test passed. Direct live end-to-end smoke with this adapter remains unverified.
- M5: The permission reviewer held the proposed source-analysis upload. The implementation instead reads branch evidence via the Cloud Web API. Without an externally produced analysis matching the verified commit and an available token, the gate stays unchecked. Final public recheck: main `NONE`, build branch `not found`, no unresolved issues returned. No six-hour run or green gate is claimed.
- The Omega smoke enforces a hard remaining-dollar limit. Tirion exposes request and time limits, not an enforceable dollar cap; the smoke checks remaining spend before launch and logs the estimate afterwards. Normal runs make no paid model calls.
