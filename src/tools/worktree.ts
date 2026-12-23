import { appendFileSync, existsSync, mkdirSync, readFileSync, realpathSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import type { Job, Ledger } from '../ledger/store.ts';
import { once } from '../roles/foreman.ts';
import type { Command, Outcome } from './command.ts';

const metadataNames = ['.DS_Store', 'Thumbs.db'];

export function isMetadata(path: string) {
  const name = basename(path);
  return metadataNames.includes(name) || name.startsWith('._');
}

function excludeMetadata(repo: string) {
  // Linked worktrees share the target clone's local excludes, not its tracked .gitignore.
  const info = join(repo, '.git', 'info');
  if (!existsSync(info)) mkdirSync(info);
  const exclude = join(info, 'exclude');
  const existing = existsSync(exclude) ? readFileSync(exclude, 'utf8') : '';
  const lines = new Set(existing.split(/\r?\n/));
  const missing = [...metadataNames, '._*'].filter(pattern => !lines.has(pattern));
  if (!missing.length) return;
  const separator = existing && !existing.endsWith('\n') ? '\n' : '';
  appendFileSync(exclude, `${separator}${missing.join('\n')}\n`);
}

export function branch(job: Job) {
  return `milkrun/${job.dep}-${job.from}-to-${job.to}`;
}

export function tree(ledger: Ledger, job: Job) {
  return resolve(ledger.root, 'trees', String(job.id));
}

export function restoreGenerated(dir: string, job: Job, run: Command): Outcome {
  const git = (...args: string[]) => run(dir, 'git', args);
  const current = git('branch', '--show-current');
  if (!current.ok || current.output.trim() !== branch(job)) return { ok: false, output: 'Unexpected worktree branch' };
  // A missing pathspec fails the whole checkout. Only restore directories present in this commit.
  const tracked = git('ls-tree', '-d', '--name-only', 'HEAD', '--', 'dist', 'lib');
  if (!tracked.ok) return tracked;
  const dirs = tracked.output.split('\n').filter(path => path === 'dist' || path === 'lib');
  return dirs.length ? git('checkout', 'HEAD', '--', ...dirs) : tracked;
}

export function checkpoint(dir: string, job: Job, run: Command): Outcome {
  const git = (...args: string[]) => run(dir, 'git', args);
  const restored = restoreGenerated(dir, job, run);
  if (!restored.ok) return restored;
  const changes = git('diff', '--name-only', 'HEAD');
  if (!changes.ok) return changes;
  if (changes.output.trim()) {
    const paths = changes.output.trim().split('\n');
    const allowed = /^(?:package(?:-lock)?\.json|src\/[\w./-]+)$/;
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

export function recoverRepair(ledger: Ledger, job: Job, head: string, run: Command) {
  const dir = tree(ledger, job);
  const git = (...args: string[]) => run(dir, 'git', args);
  const common = git('rev-parse', '--path-format=absolute', '--git-common-dir');
  if (!head || !common.ok || realpathSync(dir) !== dir || !existsSync(join(dir, '.git')) ||
      common.output.trim() !== join(job.repo, '.git') || git('rev-parse', '--show-toplevel').output.trim() !== dir ||
      git('branch', '--show-current').output.trim() !== branch(job) || git('rev-parse', 'HEAD').output.trim() !== head) return false;
  return git('restore', '--staged', '--', '.').ok && git('checkout', '--', '.').ok && git('clean', '-fd').ok;
}

function installed(dir: string, job: Job) {
  const file = join(dir, 'node_modules', job.dep, 'package.json');
  if (!existsSync(file)) return false;
  const version = JSON.parse(readFileSync(file, 'utf8')).version;
  const lock = JSON.parse(readFileSync(join(dir, 'package-lock.json'), 'utf8'));
  return version === job.to && lock.packages[`node_modules/${job.dep}`]?.version === job.to;
}

export async function prepare(ledger: Ledger, job: Job, run: Command): Promise<Outcome> {
  try { excludeMetadata(job.repo); }
  catch { return { ok: false, output: 'Cannot update target Git metadata exclusions' }; }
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
