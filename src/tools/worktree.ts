import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Job, Ledger } from '../ledger/store.ts';
import { once } from '../roles/foreman.ts';
import type { Command, Outcome } from './command.ts';

export function branch(job: Job) {
  return `milkrun/${job.dep}-${job.from}-to-${job.to}`;
}

export function tree(ledger: Ledger, job: Job) {
  return resolve(ledger.root, 'trees', String(job.id));
}

export function checkpoint(dir: string, job: Job, run: Command): Outcome {
  const git = (...args: string[]) => run(dir, 'git', args);
  const current = git('branch', '--show-current');
  if (!current.ok || current.output.trim() !== branch(job)) return { ok: false, output: 'Unexpected worktree branch' };
  const changes = git('diff', '--name-only', 'HEAD');
  if (!changes.ok) return changes;
  if (changes.output.trim()) {
    const paths = changes.output.trim().split('\n');
    const allowed = /^(?:package(?:-lock)?\.json|src\/[\w/-]+\.ts)$/;
    if (paths.some(file => !allowed.test(file))) return { ok: false, output: 'Unexpected migration files' };
    const stage = git('add', '--', ...paths);
    if (!stage.ok) return stage;
    const status = git('status', '--short');
    if (!status.ok || status.output.trimEnd().split('\n').some(row => !paths.includes(row.slice(3)))) {
      return { ok: false, output: 'Unexpected staged or untracked files' };
    }
    const commit = git('-c', 'user.name=Milkrun', '-c', 'user.email=fixture@localhost',
      'commit', '-qm', `chore: update ${job.dep} to ${job.to}`);
    if (!commit.ok) return commit;
  }
  const clean = git('status', '--short');
  if (!clean.ok || clean.output) return { ok: false, output: 'Worktree has unverified changes' };
  return git('rev-parse', 'HEAD');
}

function installed(dir: string, job: Job) {
  const file = join(dir, 'node_modules', job.dep, 'package.json');
  if (!existsSync(file)) return false;
  const version = JSON.parse(readFileSync(file, 'utf8')).version;
  const lock = JSON.parse(readFileSync(join(dir, 'package-lock.json'), 'utf8'));
  return version === job.to && lock.packages[`node_modules/${job.dep}`]?.version === job.to;
}

export async function prepare(ledger: Ledger, job: Job, run: Command): Promise<Outcome> {
  const dir = tree(ledger, job);
  const name = branch(job);
  const worktree = await once(ledger, job, {
    role: 'Fitter', name: 'worktree',
    reconcile: async () => {
      const actual = run(dir, 'git', ['branch', '--show-current']);
      if (actual.ok && actual.output.trim() === name) return { ok: true, output: name };
    },
    run: async () => run(job.repo, 'git', ['worktree', 'add', '-b', name, dir, 'HEAD']),
  });
  if (!worktree.ok) return worktree;
  return once(ledger, job, {
    role: 'Fitter', name: 'install',
    reconcile: async () => installed(dir, job) ? { ok: true, output: job.to } : undefined,
    run: async () => run(dir, 'npm', ['install', `${job.dep}@${job.to}`, '--save-exact', '--ignore-scripts', '--no-audit']),
  });
}
