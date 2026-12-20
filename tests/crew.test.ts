import { readFileSync, writeFileSync } from 'node:fs';
import { expect, test, vi } from 'vitest';
import { openShift, shiftContext } from '../src/ledger/shift.ts';
import { runCrew } from '../src/roles/crew.ts';
import { headless } from '../src/tools/tirion.ts';
import { command, type Command } from '../src/tools/command.ts';
import { tree } from '../src/tools/worktree.ts';
import { fakeSonar } from '../src/tools/sonar.ts';
import { crew } from './crew.ts';

vi.mock('../src/ledger/log.ts', () => ({ log: vi.fn() }));

test('the deadline stops at a nested checkpoint, then a later shift resumes without reinstalling', async () => {
  const { ledger, repo } = crew();
  const { shift } = openShift(ledger, [repo], 60000);
  for (const dep of ['picocolors', 'nanoid']) ledger.enqueue({ repo, dep, from: '1.0.0', to: '1.0.1', risk: 1 });
  const npm: string[] = [];
  const run: Command = (cwd, program, args) => {
    if (program === 'git') return command(cwd, program, args);
    npm.push(args[0]);
    if (args[0] === 'install') shift.ends = Date.now();
    return { ok: true, output: '' };
  };
  const ai = { ask: async () => '', stopped: () => false };
  const [job, other] = ledger.jobs(repo);
  const work = () => runCrew(ledger, job, fakeSonar(), { run }, ai);
  await shiftContext.run(shift, work);
  expect(ledger.result(job.id, 'install')).toMatchObject({ ok: true });
  expect(ledger.attempt(job.id, 'initial:build')).toBeUndefined();
  expect(ledger.jobs(repo)[0].state).toBe('read');
  await shiftContext.run({ ...shift, ends: Date.now() + 60000 }, work);
  expect(npm.filter(arg => arg === 'install')).toHaveLength(1);
  expect(ledger.jobs(repo)[0].state).toBe('reported');
  expect(ledger.attempt(other.id, 'read')).toBeUndefined();
});

test('a mocked Tirion edit produces a local commit and a HOLD; restart does not repeat tools', async () => {
  const { ledger, repo } = crew();
  ledger.enqueue({ repo, dep: 'date-fns', from: '2.30.0', to: '4.4.0', risk: 3 });
  const run: Command = (cwd, program, args) => {
    if (program === 'git') return command(cwd, program, args);
    if (['pack', 'view'].includes(args[0])) return { ok: false, output: '' };
    const source = readFileSync(`${cwd}/src/ticket.ts`, 'utf8');
    if (program === 'tirion') {
      writeFileSync(`${cwd}/src/ticket.ts`, source.replace('import format', 'import { format }'));
      return { ok: true, output: '{"outcome":{"status":"completed"}}' };
    }
    expect(program).toBe('npm');
    if (args[0] === 'run' && source.startsWith('import format')) {
      return { ok: false, output: 'src/ticket.ts(1,8): error TS2613: Module has no default export. Use import { format }' };
    }
    return { ok: true, output: 'passed' };
  };
  const tools = { run: vi.fn(run), repair: headless(run) };
  const ai = { ask: async () => '', stopped: () => false };
  await runCrew(ledger, repo, fakeSonar(), tools, ai);
  const [job] = ledger.jobs(repo);
  expect(job.verdict).toBe('HOLD');
  expect(ledger.result(job.id, 'fit')).toMatchObject({ migrated: true });
  expect(ledger.result(job.id, 'revision:0')).toMatchObject({ ok: true });
  expect(command(tree(ledger, job), 'git', ['log', '-1', '--format=%s']).output).toContain('update date-fns');
  tools.run.mockClear();
  await runCrew(ledger, repo, fakeSonar(), tools, ai);
  expect(tools.run).not.toHaveBeenCalled();
});
