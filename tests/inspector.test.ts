import { expect, test, vi } from 'vitest';
import { pendingDraft, recheck } from '../src/roles/recheck.ts';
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

test.each(['passed', 'failed'] as const)('idle polls refresh a pending draft to %s without repeating tests or comments', async status => {
  const { ledger, job } = prepared();
  const pull = { number: 4, fork: 'dev/demo', revision: 'tested', url: 'draft' };
  const fork = { publish: vi.fn(() => pull), comment: vi.fn() };
  const pending = { status: 'unchecked' as const, pending: true, issues: [], detail: 'pending' };
  const saved = await inspect(ledger, job, { check: async () => pending }, { run: green, fork });
  ledger.finish(ledger.start(job.id, 'inspect'), saved, 'inspected');
  ledger.finish(ledger.start(job.id, 'report'), decide(job, saved), 'reported');
  const [held] = ledger.jobs(job.repo);
  expect(pendingDraft(ledger, held)).toBe(true);
  const check = vi.fn().mockResolvedValueOnce(pending).mockResolvedValue({ status, issues: [], detail: 'definitive' });
  for (let i = 0; i < 3; i++) await recheck(ledger, held, { check }, fork);
  expect(check).toHaveBeenCalledTimes(2);
  expect(check).toHaveBeenCalledWith(expect.objectContaining({ pull, singlePoll: true }));
  expect(pendingDraft(ledger, held)).toBe(false);
  expect(fork.publish).toHaveBeenCalledTimes(1);
  expect(fork.comment).toHaveBeenCalledTimes(status === 'passed' ? 1 : 0);
  const verdict = status === 'passed' ? 'SHIP' : 'HOLD';
  expect(ledger.jobs(job.repo)[0].verdict).toBe(verdict);
  expect(ledger.result(job.id, 'report')).toMatchObject({ verdict, reason: expect.stringContaining('definitive') });
  expect(ledger.result(job.id, 'inspect')).toMatchObject({ gate: { status } });
});

test('a failed cloud request and flaky tests are both recorded', async () => {
  const { ledger, job } = prepared();
  const run = vi.fn(green).mockReturnValueOnce({ ok: false, output: 'failure' });
  const result = await inspect(ledger, job, { check: async () => { throw new Error('HTTP 500'); } }, { run });
  const verdict = decide(job, result);
  expect(verdict.reason).toContain('flaky');
  expect(verdict.reason).toContain('not checked');
});
