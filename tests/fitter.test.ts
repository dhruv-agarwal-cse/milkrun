import { expect, test, vi } from 'vitest';
import { fit, refit } from '../src/roles/fitter.ts';
import { headless } from '../src/tools/tirion.ts';
import { command, type Command } from '../src/tools/command.ts';
import { branch, tree } from '../src/tools/worktree.ts';
import { crew } from './crew.ts';
import { applyImport } from '../src/tools/proposal.ts';
import { readFileSync } from 'node:fs';

vi.mock('../src/ledger/log.ts', () => ({ log: vi.fn() }));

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
      return { ok: true, output: '{"answer":"fixed"}' };
    }
    return { ok: args[0] !== 'run' || calls.length > 0, output: 'no default export' };
  };
  const tools = { run, repair: headless(run) };
  expect(await fit(ledger, job, tools)).toMatchObject({ ok: true, migrated: true });
  expect(command(tree(ledger, job), 'git', ['branch', '--show-current']).output.trim()).toBe(branch(job));
  expect(calls[0]).toContain('fail-on-ask');
  expect(calls[0][1]).toContain('no default export');
  expect(ledger.result(job.id, 'tirion:migration')).toMatchObject({ result: { answer: 'fixed' } });
  await fit(ledger, job, tools);
  expect(calls).toHaveLength(1);
  await refit(ledger, job, tools, 'sonar1', 'new issue');
  expect(await refit(ledger, job, tools, 'sonar2', 'new issue')).toMatchObject({ ok: false });
  expect(calls).toHaveLength(2);
});

test('only apply a proposed import if the compiler and original source agree', () => {
  const { job } = setup();
  const error = 'src/ticket.ts(1,8): error TS2613: Module has no default export. Did you mean to use import { format }';
  const before = "import format from 'date-fns/format';";
  const after = "import { format } from 'date-fns/format';";
  expect(applyImport(job.repo, job, error, before)).toBe(false);
  expect(applyImport(job.repo, job, error, `${before}\n${after}\nnot code`)).toBe(true);
  const source = readFileSync(`${job.repo}/src/ticket.ts`, 'utf8');
  expect(source).toContain(after);
  expect(source).not.toContain('not code');
});

test('invalid output and timeouts cannot be migrations', async () => {
  const { ledger, job } = setup();
  const repair = headless((_, program) => program === 'git' ? { ok: true, output: 'src/ticket.ts' } : { ok: false, output: 'timeout' });
  expect(await refit(ledger, job, { repair }, 'migration', 'broken')).toMatchObject({ ok: false });
});
