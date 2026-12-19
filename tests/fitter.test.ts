import { expect, test, vi } from 'vitest';
import { fit, refit } from '../src/roles/fitter.ts';
import { editable, headless } from '../src/tools/tirion.ts';
import { command, type Command } from '../src/tools/command.ts';
import { branch, tree } from '../src/tools/worktree.ts';
import { crew } from './crew.ts';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';

vi.mock('../src/ledger/log.ts', () => ({ log: vi.fn() }));

test('snapshot suffixes and test segments are distinct from ordinary source names', () => {
  expect(editable('src/view.SNAP')).toBe(false);
  expect(editable('src/__tests__/view.ts')).toBe(false);
  expect(editable('src/view.snap.ts')).toBe(true);
  expect(editable('src/contest.ts')).toBe(true);
});

function setup() {
  const { ledger, repo } = crew();
  ledger.enqueue({ repo, dep: 'date-fns', from: '2.30.0', to: '4.4.0', risk: 3 });
  return { ledger, job: ledger.jobs(repo)[0] };
}

test('one worktree, failed build, bounded migration and retest with journaled JSON', async () => {
  const { ledger, job } = setup();
  const calls: string[][] = [];
  const run: Command = (cwd, program, args) => {
    if (program === 'git') return command(cwd, program, args);
    if (program === 'tirion') {
      calls.push(args);
      appendFileSync(`${cwd}/src/ticket.ts`, '\n');
      return { ok: true, output: '{"answer":"fixed"}' };
    }
    return { ok: args[0] !== 'run' || calls.length > 0, output: 'no default export' };
  };
  const tools = { run, repair: headless(run) };
  expect(await fit(ledger, job, tools)).toMatchObject({ ok: true, migrated: true });
  expect(command(tree(ledger, job), 'git', ['branch', '--show-current']).output.trim()).toBe(branch(job));
  expect(calls[0].slice(2)).toEqual(['--format', 'result-json', '--timeout', '900', '--prompt-permission-mode', 'fail-on-ask', '--max-model-requests', '12', '--no-subagents']);
  expect(calls[0][1]).not.toContain('ticket.test.ts');
  expect(ledger.result(job.id, 'tirion:migration')).toMatchObject({ stat: expect.stringContaining('ticket.ts') });
  expect(calls[0][1]).toContain('no default export');
  expect(ledger.result(job.id, 'tirion:migration')).toMatchObject({ result: { answer: 'fixed' } });
  await fit(ledger, job, tools);
  expect(calls).toHaveLength(1);
  await refit(ledger, job, tools, 'sonar1', 'new issue');
  expect(await refit(ledger, job, tools, 'sonar2', 'new issue')).toMatchObject({ ok: false });
  expect(calls).toHaveLength(2);
});

test.each(['src/ticket.test.ts', 'package-lock.json', 'README.md', 'src/new.spec.ts', 'src/test.ts'])('rejects changes to %s', async file => {
  const { ledger, job } = setup();
  const run: Command = (cwd, program, args) => {
    if (program === 'git') return command(cwd, program, args);
    if (program === 'tirion') {
      appendFileSync(`${cwd}/${file}`, '\n');
      return { ok: true, output: '{}' };
    }
    return { ok: args[0] === 'install', output: 'broken' };
  };
  expect(await fit(ledger, job, { run, repair: headless(run) })).toMatchObject({ ok: false, reason: expect.stringContaining(file) });
});

test.each([1, 2])('interruption resets only the job tree and respects a limit of %i', async limit => {
  const { ledger, job } = setup();
  const dir = tree(ledger, job);
  const run: Command = (cwd, program, args) => program === 'git' ? command(cwd, program, args) : { ok: true, output: '' };
  await fit(ledger, job, { run });
  const repair = vi.fn(() => {
    appendFileSync(`${dir}/src/ticket.ts`, 'broken');
    appendFileSync(`${dir}/stray`, 'stray');
    throw new Error('interruption');
  });
  await expect(refit(ledger, job, { run, repair, limit }, 'migration', 'error')).rejects.toThrow('interruption');
  const retry = vi.fn(() => ({ ok: true, reason: 'fixed' }));
  await refit(ledger, job, { run, repair: retry, limit }, 'migration', 'error');
  expect(retry).toHaveBeenCalledTimes(limit - 1);
  expect(existsSync(`${dir}/stray`)).toBe(false);
  expect(readFileSync(`${dir}/src/ticket.ts`, 'utf8')).not.toContain('broken');
  expect(ledger.db.prepare("SELECT * FROM steps WHERE step='tirion:migration'").all()).toHaveLength(limit);
});

test('invalid output and timeouts cannot be migrations', async () => {
  const { ledger, job } = setup();
  const run: Command = (cwd, program, args) => {
    if (program === 'git') return command(cwd, program, args);
    if (program === 'tirion') return { ok: false, output: 'timeout' };
    return { ok: args[0] === 'install', output: 'broken' };
  };
  const result = await fit(ledger, job, { run, repair: headless(run) });
  expect(result).toMatchObject({ ok: false, reason: expect.stringContaining('timed out') });
});
