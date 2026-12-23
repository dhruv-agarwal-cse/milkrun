import { expect, test, vi } from 'vitest';
import { agents } from '../src/agents.ts';
import { log } from '../src/ledger/log.ts';
import { parseReading, readUpdate } from '../src/roles/reader.ts';
import { runCrew } from '../src/roles/crew.ts';
import { fakeSonar } from '../src/tools/sonar.ts';
import { command, type Command } from '../src/tools/command.ts';
import { crew } from './crew.ts';

vi.mock('../src/ledger/log.ts', () => ({ log: vi.fn() }));
const reading = { breakingChanges: ['named export'], affectsUs: true, callSites: ['src/ticket.ts:1'], notes: 'change import' };

function setup() {
  const { ledger, repo } = crew();
  ledger.enqueue({ repo, dep: 'date-fns', from: '2.30.0', to: '4.4.0', risk: 3 });
  return { ledger, repo, job: ledger.jobs(repo)[0] };
}

function commands(packaged: boolean): Command {
  return (cwd, program, args) => {
    if (program === 'git') return command(cwd, program, args);
    if (args[0] === 'pack') return { ok: true, output: '[{"filename":"dep.tgz"}]' };
    if (args.includes('package/CHANGELOG.md')) return { ok: packaged, output: '## v5.0.0\nfuture\n## v3.0.0\nchanged\n## 2.30.0\nold' };
    if (args.includes('package/package.json')) return { ok: true, output: '{"repository":"https://github.com/date-fns/date-fns.git"}' };
    if (program === 'gh') return { ok: true, output: '[{"tag_name":"v3.0.0","body":"changed"}]' };
    return { ok: true, output: '' };
  };
}

test('Reader keeps aliases and require bindings but skips long unterminated declarations', async () => {
  const { ledger, job } = setup();
  const imports = [
    `import ${' '.repeat(50000)}unfinished;`,
    `import type { Day, format as show }   from 'date-fns';`,
    `const { parse: read } = require('date-fns');`,
    `import defaultName from 'date-fns/format';`,
  ].join('\n');
  const git = vi.fn().mockReturnValueOnce({ ok: true, output: imports }).mockReturnValue({ ok: true, output: '' });
  const run: Command = (dir, program, args) => program === 'git' ? git(args) : commands(true)(dir, program, args);
  await readUpdate(ledger, job, { ask: async () => JSON.stringify(reading), stopped: () => false }, run);
  expect(git).toHaveBeenLastCalledWith(['grep', '-n', '-F', '-e', 'Day', '-e', 'format', '-e', 'show',
    '-e', 'parse', '-e', 'read', '-e', 'defaultName', '--', 'src']);
});

test.each([true, false])('Reader bounds versions and supplies usage; packaged=%s', async packaged => {
  const { ledger, job } = setup();
  const ask = vi.fn(async () => JSON.stringify(reading));
  const ai = { ask, stopped: () => false };
  expect(await readUpdate(ledger, job, ai, commands(packaged))).toEqual(reading);
  expect(ask).toHaveBeenCalledWith(job, 'Reader', 'changes', expect.any(String), expect.stringContaining('src/ticket.ts'));
  expect(ask).toHaveBeenCalledWith(job, 'Reader', 'changes', expect.any(String), expect.stringContaining('changed'));
  expect(JSON.stringify(ask.mock.calls)).not.toMatch(/\b(?:future|old)\b/);
});

test('Reader accepts one fenced JSON response and still validates the evidence', () => {
  const fenced = (value: unknown) => ['  ```json', JSON.stringify(value, null, 2), '```  '].join('\r\n');
  expect(parseReading(fenced(reading))).toEqual(reading);
  expect(() => parseReading(fenced({ ...reading, affectsUs: 'false' }))).toThrow('Invalid Reader response');
  expect(() => parseReading(fenced(reading) + '\n' + fenced(reading))).toThrow();
});

test.each(['text', 'null', '{}', JSON.stringify({ ...reading, affectsUs: 'false' }),
  JSON.stringify({ ...reading, callSites: [3] })])('rejects invalid evidence %s', raw => {
  expect(() => parseReading(raw)).toThrow();
});

test('paid replies persist across restart in the same durable job; budget stops the next job', async () => {
  const { ledger, repo, job } = setup();
  ledger.enqueue({ ...job, source: 'pr', security: 1 });
  ledger.enqueue({ repo, dep: 'picocolors', from: '1.1.0', to: '1.1.1', risk: 1 });
  let budget = 0.1;
  const invoke = vi.fn(async () => {
    budget = 0;
    return { text: JSON.stringify(reading), cost: 0.1 };
  });
  const ai = agents(ledger, invoke, () => budget);
  await runCrew(ledger, repo, fakeSonar(), { run: commands(true) }, ai);
  expect(ledger.jobs(repo).map(row => row.state)).toEqual(['reported', 'queued']);
  expect(ledger.result(job.id, 'read')).toEqual(reading);
  expect(log).toHaveBeenCalledWith('Reader', job.id, 'model:Reader:changes', 'model', expect.any(String), 0.1);
  const restarted = agents(ledger, invoke, () => 1);
  await restarted.ask(job, 'Reader', 'changes', '', '');
  expect(invoke).toHaveBeenCalledTimes(1);
});
