# External checks

- SonarQube Cloud: the public issues query for `dhruv-agarwal-cse_milkrun` returned `total: 0`, but both main and default project status returned `{"projectStatus":{"status":"NONE","conditions":[],"periods":[]}}`. The branches API lists only main at dc11455. No analysis for this build branch, no verified green gate. No scanner credentials configured. Do not treat zero issues on main as a pass for this code.
