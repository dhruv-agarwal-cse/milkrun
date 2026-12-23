import { expect, test, vi } from 'vitest';
import { fit, refit } from '../src/roles/fitter.ts';
import { editable, headless } from '../src/tools/tirion.ts';
import { command, type Command } from '../src/tools/command.ts';
import { branch, checkpoint, tree } from '../src/tools/worktree.ts';
import { crew } from './crew.ts';
import { inspect } from '../src/roles/inspector.ts';
import { fakeSonar } from '../src/tools/sonar.ts';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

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

test('worktree checkpoints ignore OS metadata and keep existing local exclusions on replay', async () => {
  const { ledger, job } = setup();
  const exclude = `${job.repo}/.git/info/exclude`;
  writeFileSync(exclude, 'local-only\r\nThumbs.db');
  const run: Command = (cwd, program, args) => program === 'git' ? command(cwd, program, args) : { ok: true, output: '' };
  for (let i = 0; i < 2; i++) expect(await fit(ledger, job, { run })).toMatchObject({ ok: true });
  const dir = tree(ledger, job);
  for (const name of ['.DS_Store', 'src/.DS_Store', 'src/._ticket.ts', 'Thumbs.db']) writeFileSync(`${dir}/${name}`, 'junk');
  appendFileSync(`${dir}/package.json`, '\n');
  expect(checkpoint(dir, job, run)).toMatchObject({ ok: true });
  expect(command(dir, 'git', ['diff', '--name-only', 'HEAD^', 'HEAD']).output).toBe('package.json\n');
  expect(readFileSync(exclude, 'utf8').trim().split(/\r?\n/).sort()).toEqual(['.DS_Store', '._*', 'Thumbs.db', 'local-only']);
  writeFileSync(`${dir}/.DS_Store.bak`, 'unexpected');
  expect(checkpoint(dir, job, run).ok).toBe(false);
});

test('audit skips OS metadata even when listed, but still requires a source edit and rejects other files', async () => {
  const { ledger, job } = setup();
  const dir = tree(ledger, job);
  let extra = '.DS_Store\0src/._ticket.ts\0src/Thumbs.db\0';
  const run: Command = (cwd, program, args) => {
    if (program === 'tirion') return { ok: true, output: '{}' };
    if (args.includes('--others')) return { ok: true, output: extra };
    return program === 'git' ? command(cwd, program, args) : { ok: true, output: '' };
  };
  await fit(ledger, job, { run });
  const repair = headless(run);
  expect(repair(dir, job, 'broken')).toMatchObject({ ok: false, rejected: [] });
  appendFileSync(`${dir}/src/ticket.ts`, '\n');
  expect(repair(dir, job, 'broken')).toMatchObject({ ok: true, rejected: [] });
  extra += 'src/Thumbs.db.bak\0';
  expect(repair(dir, job, 'broken')).toMatchObject({ ok: false, rejected: ['src/Thumbs.db.bak'] });
});

test.each([['dist'], ['lib'], ['dist', 'lib']])('restores generated output in %s before each checkpoint', async (...dirs) => {
  const { ledger, job } = setup();
  const git = (...args: string[]) => command(job.repo, 'git', args);
  writeFileSync(`${job.repo}/.gitignore`, 'node_modules/\n.milkrun/\n');
  for (const dir of dirs) {
    mkdirSync(`${job.repo}/${dir}`);
    writeFileSync(`${job.repo}/${dir}/index.js`, 'original');
  }
  expect(git('add', '--', '.gitignore', ...dirs).ok).toBe(true);
  expect(git('status', '--short').output).toContain('index.js');
  expect(git('-c', 'user.name=Milkrun', '-c', 'user.email=fixture@localhost', 'commit', '-qm', 'track output').ok).toBe(true);
  const run: Command = (cwd, program, args) => {
    if (program === 'git') return command(cwd, program, args);
    if (args[0] === 'install') {
      for (const file of ['package.json', 'package-lock.json']) appendFileSync(`${cwd}/${file}`, '\n');
    } else {
      for (const dir of dirs) writeFileSync(`${cwd}/${dir}/index.js`, 'generated');
    }
    return { ok: true, output: '' };
  };
  const dir = tree(ledger, job);
  const result = await fit(ledger, job, { run });
  expect(result.ok).toBe(true);
  for (const folder of dirs) expect(readFileSync(`${dir}/${folder}/index.js`, 'utf8')).toBe('original');
  ledger.finish(ledger.start(job.id, 'fit'), result, 'fitted');
  const inspection = await inspect(ledger, job, fakeSonar(), { run });
  expect(inspection.passes).toBe(3);
  expect(ledger.result(job.id, 'revision:0')).toMatchObject({ ok: true });
  expect(command(dir, 'git', ['status', '--short']).output).toBe('');
  expect(command(dir, 'git', ['diff', '--name-only', 'HEAD^', 'HEAD']).output).toBe('package-lock.json\npackage.json\n');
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
