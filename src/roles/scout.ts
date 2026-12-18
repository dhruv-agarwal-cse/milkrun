import { readFileSync } from 'node:fs';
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

export function scout(ledger: Ledger, repo: string, run: Command = command) {
  const { dependencies } = JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8'));
  const scan = run(repo, 'npm', ['outdated', '--json']);
  if (!scan.ok && scan.code !== 1) throw new Error('npm outdated failed');
  const entries: Record<string, { current: string; latest: string }> = JSON.parse(scan.output);
  if (entries.error) throw new Error('npm registry lookup failed');
  const version = /^\d+\.\d+\.\d+$/;
  for (const [dep, { current: from, latest: to }] of Object.entries(entries)) {
    if (!Object.hasOwn(dependencies ?? {}, dep) || from === to) continue;
    if (!/^(?:@[\w-]+\/)?[a-zA-Z0-9][\w.-]*$/.test(dep) || !version.test(from) || !version.test(to)) {
      throw new Error('Expected installed npm packages with stable versions');
    }
    ledger.enqueue({ repo, dep, from, to, risk: rank(from, to) });
  }
  const jobs = ledger.jobs(repo);
  log('Scout', 0, 'outdated', 'done', `${jobs.length} runtime jobs`);
  return jobs;
}
