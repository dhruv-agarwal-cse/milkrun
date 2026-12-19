import { botPulls, parseBot, type Version } from '../tools/bots.ts';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Ledger } from '../ledger/store.ts';
import { log } from '../ledger/log.ts';
import { command, type Command } from '../tools/command.ts';

function rank(from: string, to: string) {
  const a = from.split('.');
  const b = to.split('.');
  if (a[0] !== b[0]) return 3;
  return a[1] === b[1] ? 1 : 2;
}

function discoverBots(ledger: Ledger, repo: string, run: Command, upstream: string, versions: Record<string, Version>) {
  try {
    for (const pull of botPulls(repo, upstream, run)) {
      const update = parseBot(pull, versions);
      if (update) ledger.enqueue({ repo, ...update, risk: rank(update.from, update.to) });
    }
  } catch {
    log('Scout', 0, 'bot-prs', 'failed', `Cannot verify upstream PRs for ${upstream}; using npm only`);
  }
}

function stable(version: unknown): version is string {
  return typeof version === 'string' && /^\d+\.\d+\.\d+$/.test(version);
}

export function scout(ledger: Ledger, repo: string, run: Command = command, upstream?: string) {
  const { dependencies, devDependencies } = JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8'));
  const scan = run(repo, 'npm', ['outdated', '--json']);
  if (!scan.ok && scan.code !== 1) throw new Error('npm outdated failed');
  const entries: Record<string, Version | null> = JSON.parse(scan.output);
  if (entries.error) throw new Error('npm registry lookup failed');
  const lockPath = join(repo, 'package-lock.json');
  const lock = existsSync(lockPath) ? JSON.parse(readFileSync(lockPath, 'utf8')).packages : {};
  const versions: Record<string, Version> = Object.create(null);
  for (const dep of Object.keys({ ...dependencies, ...devDependencies })) {
    const outdated = Object.hasOwn(entries, dep);
    const current = outdated ? entries[dep]?.current : lock?.[`node_modules/${dep}`]?.version;
    const latest = entries[dep]?.latest;
    if (!stable(current) || (outdated && !stable(latest))) {
      const field = stable(current) ? 'latest' : 'current';
      log('Scout', 0, 'outdated', 'skipped', `${repo}: ${dep} has a missing or non-stable ${field} version`);
      continue;
    }
    versions[dep] = { current, latest };
    if (!latest || current === latest) continue;
    if (!/^(?:@[\w.-]+\/)?[a-zA-Z0-9][\w.-]*$/.test(dep)) throw new Error('Invalid npm package name');
    ledger.enqueue({ repo, dep, from: current, to: latest, risk: rank(current, latest) });
  }
  if (upstream) discoverBots(ledger, repo, run, upstream, versions);
  const jobs = ledger.jobs(repo);
  log('Scout', 0, 'outdated', 'done', `${jobs.length} jobs, ${jobs.filter(job => job.source).length} from upstream PRs`);
  return jobs;
}
