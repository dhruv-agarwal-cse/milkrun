import { copyFixture } from '../tools/fixture.ts';
import { Ledger } from '../ledger/store.ts';
import { remainingBudget } from '../ledger/log.ts';
import { headless } from '../tools/tirion.ts';
import { fit, type Fit } from '../roles/fitter.ts';
import { foreman } from '../roles/foreman.ts';
import { tree } from '../tools/worktree.ts';

import { resolve } from 'node:path';
import { execute, type Command } from '../tools/command.ts';

remainingBudget();
if (!process.env.ANTHROPIC_API_KEY) process.loadEnvFile();
const repo = copyFixture();
const isolated: Command = (cwd, program, args) => {
  if (program !== 'tirion') return execute(cwd, program, args);
  return execute(cwd, program, [...args, '--max-model-requests', '8', '--no-subagents'], {
    HOME: `${repo}-smoke`, TIRION_HOME: `${repo}-smoke/runtime`,
    TIRION_SETTINGS_PATH: resolve('src/smoke/provider.toml'),
    ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
  });
};
const ledger = new Ledger(`${repo}-smoke`);
ledger.enqueue({ repo, dep: 'date-fns', from: '2.30.0', to: '4.4.0', risk: 3 });
const [job] = ledger.jobs(repo);
console.log('Smoke worktree:', tree(ledger, job));
await foreman(ledger, repo, [{ name: 'fit', state: 'fitted', role: 'Fitter',
  run: job => fit(ledger, job, { repair: headless(isolated), limit: 1 }) }]);
const result = ledger.result<Fit>(job.id, 'fit');
ledger.db.close();
if (!result?.migrated) throw new Error(result?.reason ?? 'No migration');
console.log(result.reason);
