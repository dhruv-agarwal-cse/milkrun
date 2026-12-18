import { expect, test, vi } from 'vitest';
import { inspect } from '../src/roles/inspector.ts';
import { decide } from '../src/roles/clerk.ts';
import { fakeSonar } from '../src/tools/sonar.ts';
import { crew } from './crew.ts';

vi.mock('../src/ledger/log.ts', () => ({ log: vi.fn() }));

function prepared() {
  const { ledger, repo } = crew();
  ledger.enqueue({ repo, dep: 'picocolors', from: '1.1.0', to: '1.1.1', risk: 1 });
  const [job] = ledger.jobs(repo);
  ledger.finish(ledger.start(job.id, 'fit'), { ok: true, reason: 'build passed' }, 'fitted');
  return { ledger, job };
}

const green = (_dir: string, program: string, args: string[]) => {
  if (program !== 'git') return { ok: true, output: 'passed' };
  return { ok: true, output: args[0] === 'branch' ? 'milkrun/picocolors-1.1.0-to-1.1.1' : '' };
};

test('no token: inspect exactly three times and never ship, including on replay', async () => {
  const { ledger, job } = prepared();
  const run = vi.fn(green);
  const result = await inspect(ledger, job, fakeSonar(), { run });
  expect(decide(job, result)).toMatchObject({ verdict: 'HOLD', reason: expect.stringContaining('quality gate not checked') });
  await inspect(ledger, job, fakeSonar(), { run });
  expect(run.mock.calls.filter(([, program]) => program === 'npm')).toHaveLength(3);
});

test.each([1, 2, 3])('new Sonar issues for %i rounds trigger at most two repairs', async failures => {
  const { ledger, job } = prepared();
  const repair = vi.fn(() => ({ ok: true, reason: 'fixed' }));
  const result = await inspect(ledger, job, { check: async ({ round }) => ({
    status: 'passed', issues: round < failures ? ['S123: issue'] : [], detail: 'ok',
  }) }, { run: green, repair });
  expect(repair).toHaveBeenCalledTimes(Math.min(2, failures));
  expect(decide(job, result).verdict).toBe(failures > 2 ? 'HOLD' : 'SHIP');
});

test('a failed cloud request and flaky tests are both recorded', async () => {
  const { ledger, job } = prepared();
  const run = vi.fn(green).mockReturnValueOnce({ ok: false, output: 'failure' });
  const result = await inspect(ledger, job, { check: async () => { throw new Error('HTTP 500'); } }, { run });
  const verdict = decide(job, result);
  expect(verdict.reason).toContain('flaky');
  expect(verdict.reason).toContain('not checked');
});
