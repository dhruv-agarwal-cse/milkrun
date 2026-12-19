import config from '../../milkrun.config.ts';
import type { Job, Ledger } from '../ledger/store.ts';
import { log } from '../ledger/log.ts';
import { command, type Command } from '../tools/command.ts';
import type { Fork } from '../tools/fork.ts';
import type { Repair, RepairResult } from '../tools/tirion.ts';
import { checkpoint, prepare, recoverRepair, restoreGenerated, tree } from '../tools/worktree.ts';
import { once } from './foreman.ts';

export interface Fit { ok: boolean; reason: string; peer?: boolean; migrated?: boolean }
export interface Tools { fork?: Fork; run?: Command; repair?: Repair; limit?: number; stopped?: () => boolean }

async function check(ledger: Ledger, job: Job, run: Command, label: string) {
  const dir = tree(ledger, job);
  const verify = (name: string, args: string[]) => once(ledger, job, {
    name: `${label}:${name}`, role: 'Fitter', run: async () => run(dir, 'npm', args),
  });
  const build = await verify('build', ['run', 'build']);
  const test = await verify('test', ['test']);
  const restored = restoreGenerated(dir, job, run);
  if (!restored.ok) return { ok: false, output: 'Cannot restore tracked build output', cleanupFailed: true };
  return { ok: build.ok && test.ok, output: [build, test].filter(item => !item.ok).map(item => item.output).join('\n') };
}

export async function refit(ledger: Ledger, job: Job, tools: Tools, label: string, failure: string): Promise<Fit> {
  const repair = tools.repair;
  if (!repair) return { ok: false, reason: 'No repair provider' };
  if (tools.stopped?.()) return { ok: false, reason: 'Nightly budget exhausted' };
  const name = `tirion:${label}`;
  const run = tools.run ?? command;
  const save = async () => checkpoint(tree(ledger, job), job, run);
  const baseline = await once(ledger, job, { name: `baseline:${label}`, role: 'Fitter', run: save, reconcile: save });
  if (!baseline.ok) return { ok: false, reason: 'Cannot checkpoint before repair' };
  const count = ledger.db.prepare("SELECT count(*) AS n FROM steps WHERE job=? AND step LIKE 'tirion:%'").get(job.id);
  const exhausted = Number(count?.n) >= Math.min(config.maxTirionCalls, tools.limit ?? 2);
  const limit = { ok: false, reason: 'Tirion call limit reached' };
  if (!ledger.attempt(job.id, name) && exhausted) return limit;
  const fixed = await once<RepairResult>(ledger, job, {
    name, role: 'Fitter',
    reconcile: async () => {
      if (!recoverRepair(ledger, job, baseline.output.trim(), run)) return { ok: false, reason: 'Unsafe worktree recovery' };
      return exhausted ? limit : undefined;
    },
    run: async () => {
      const reader = ledger.result<{ breakingChanges?: string[] }>(job.id, 'read');
      const result = repair(tree(ledger, job), job, failure, reader?.breakingChanges ? JSON.stringify(reader) : undefined);
      log('Fitter', job.id, name, 'call', result.reason, result.cost);
      return result;
    },
  });
  if (!fixed.ok) return { ok: false, reason: fixed.reason };
  const verified = await check(ledger, job, tools.run ?? command, label);
  return { ok: verified.ok, migrated: verified.ok, reason: verified.ok ? 'Migrated and retested' : verified.output.slice(0, 500) };
}

export async function fit(ledger: Ledger, job: Job, tools: Tools = {}): Promise<Fit> {
  const run = tools.run ?? command;
  const setup = await prepare(ledger, job, run);
  if (!setup.ok) return { ok: false, peer: /ERESOLVE.*peer|peer dep/is.test(setup.output), reason: setup.output.slice(0, 500) };
  const initial = await check(ledger, job, run, 'initial');
  if (initial.ok) return { ok: true, reason: 'Build and test passed without edits' };
  if (initial.cleanupFailed) return { ok: false, reason: initial.output };
  return refit(ledger, job, tools, 'migration', initial.output);
}
