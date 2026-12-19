import { expect, test, vi } from 'vitest';
import type { Job } from '../src/ledger/store.ts';
import { githubFork } from '../src/tools/fork.ts';
import { branch } from '../src/tools/worktree.ts';
import type { Command } from '../src/tools/command.ts';
import { inspect } from '../src/roles/inspector.ts';
import { crew } from './crew.ts';

vi.mock('../src/ledger/log.ts', () => ({ log: vi.fn() }));
const target = { path: 'demo', fork: 'dev/demo', upstream: 'org/demo', sonarProject: 'demo' };
const job: Job = { id: 1, repo: 'demo', dep: 'pkg', from: '1.0.0', to: '1.0.1', risk: 1, state: 'fitted', verdict: null };
const origin = 'git@github.com:dev/demo.git';

function remote(url = origin, base = 'main') {
  const calls: string[][] = [];
  let tip = '', exists = false, body = '';
  const run: Command = (_, program, args) => {
    calls.push([program, ...args]);
    const ok = (output: string) => ({ ok: true, output });
    switch (args[0]) {
      case 'api':
        if (args[1] === 'user') return ok('dev');
        if (args[1].endsWith('comments')) return ok(body);
        return ok(JSON.stringify({ fork: true, full_name: target.fork, parent: { full_name: target.upstream },
          owner: { login: 'dev' }, default_branch: base }));
      case 'remote': return ok(url);
      case 'branch': return ok(branch(job));
      case 'rev-parse': return ok('abc');
      case 'ls-remote': return ok(tip);
      case 'push': tip = 'abc'; return ok('');
      case 'pr':
        if (args[1] === 'create') exists = true;
        if (args[1] === 'comment') body = args.at(-1)!;
        return ok(JSON.stringify(exists ? [{ number: 42, url: 'draft', headRefOid: tip, isCrossRepository: false }] : []));
      default: throw new Error('Unexpected command');
    }
  };
  return { calls, fork: githubFork(target, job.repo, run) };
}

test('recovery reuses the exact fork head, draft and marked verdict', () => {
  const { calls, fork } = remote();
  for (let i = 0; i < 2; i++) {
    const pull = fork.publish(job, 'worktree', 'abc', 3);
    fork.comment(job, pull, { verdict: 'HOLD', reason: 'gate failed' }, { passes: 3, rounds: 0,
      fit: { ok: true, reason: 'ok' }, gate: { status: 'failed', issues: [], detail: 'ERROR' } });
  }
  expect(calls.filter(call => call[1] === 'push')).toEqual([['git', 'push', origin, `abc:refs/heads/${branch(job)}`]]);
  expect(calls.filter(call => call.includes('create'))).toEqual([expect.arrayContaining(['--draft', '--repo', target.fork, '--base', 'main'])]);
  expect(calls.filter(call => call.includes('comment'))).toHaveLength(1);
  expect(calls.flat()).not.toContain(target.upstream);
});

test.each([['git@github.com:org/demo.git', 'main'], [origin, branch(job)]])('refuses unsafe destination or default branch', (url, base) => {
  const { calls, fork } = remote(url, base);
  expect(() => fork.publish(job, 'worktree', 'abc', 3)).toThrow();
  expect(calls.flat()).not.toContain('push');
});

test('new issues publish and gate a second revision, then reuse both on resume', async () => {
  const { ledger, repo } = crew();
  ledger.enqueue({ ...job, repo });
  ledger.finish(ledger.start(job.id, 'fit'), { ok: true, reason: 'ok' }, 'fitted');
  let sha = 'a';
  const run: Command = (_, __, args) => ({ ok: true, output: args[0] === 'branch' ? branch(job) : args[0] === 'rev-parse' ? sha : '' });
  const publish = vi.fn(() => ({ number: 1, url: 'draft', revision: sha, fork: target.fork }));
  const repair = () => { sha = 'b'; return { ok: true, reason: 'fixed' }; };
  const sonar = { check: async () => ({ status: 'passed' as const, issues: sha === 'a' ? ['fix'] : [], detail: 'ok' }) };
  for (let i = 0; i < 2; i++) {
    const result = await inspect(ledger, job, sonar, { run, repair, fork: { publish, comment: vi.fn() } });
    expect(result.pull?.revision).toBe('b');
  }
  expect(publish).toHaveBeenCalledTimes(2);
});
