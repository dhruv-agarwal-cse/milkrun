import { afterEach, expect, test, vi } from 'vitest';
import { log } from '../src/ledger/log.ts';
import { openShift, shiftContext } from '../src/ledger/shift.ts';
import type { Job, Ledger } from '../src/ledger/store.ts';
import { runShift } from '../src/roles/shift.ts';
import type { Command } from '../src/tools/command.ts';
import { fakeSonar } from '../src/tools/sonar.ts';
import { targets } from '../src/tools/targets.ts';
import { crew } from './crew.ts';

vi.mock('../src/ledger/log.ts', () => ({ log: vi.fn() }));
afterEach(() => { vi.restoreAllMocks(); vi.clearAllMocks(); });
const ai = { ask: async () => '', stopped: () => false };
const minute = 60_000;
const [checkout, cache] = targets();

function clock() {
  let now = Date.now();
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  return vi.fn(async (ms: number) => { now += ms; });
}

function scan(outdated: () => object) {
  const run: Command = (_, program, args) => {
    if (program === 'gh') return { ok: true, output: '[]' };
    if (args[0] === 'outdated') return { ok: false, code: 1, output: JSON.stringify(outdated()) };
    return { ok: false, output: 'not available' };
  };
  return vi.fn(run);
}

test('single-target idle waits rescan npm and bot PRs, discover new work once and stop exactly at the deadline', async () => {
  const { ledger, repo } = crew();
  const wait = clock();
  const start = Date.now();
  const run = scan(() => Date.now() === start ? {} : { picocolors: { current: '1.1.0', latest: '1.1.1' } });
  const connect = vi.fn(() => ({ repo, upstream: 'actions/checkout', sonar: fakeSonar(), tools: { run } }));
  const report = vi.fn(async (_ledger: Ledger, jobs: Job[]) => {
    expect(jobs).toMatchObject([{ dep: 'picocolors', verdict: 'HOLD' }]);
    expect(shiftContext.getStore()?.ends).toBe(Date.now());
  });
  const shift = await runShift(ledger, { hours: '0.75', repo: checkout }, { connect, ai, wait, report });
  expect(shift.ends).toBe(start + 45 * minute);
  expect(wait.mock.calls.flat()).toEqual([20 * minute, 20 * minute, 5 * minute]);
  expect(connect.mock.calls).toEqual([[checkout], [checkout], [checkout]]);
  expect(run.mock.calls.filter(([, , args]) => args[0] === 'outdated')).toHaveLength(3);
  expect(run.mock.calls.filter(([, , args]) => args.includes('app/dependabot'))).toHaveLength(3);
  expect(run.mock.calls.filter(([, , args]) => args[0] === 'worktree')).toHaveLength(1);
  expect(log).toHaveBeenCalledWith('Foreman', 0, 'queue', 'idle', expect.stringContaining('Idle check'));
  expect(report).toHaveBeenCalledTimes(1);
});

test('restart preserves the target and remaining idle wait; expired recovery only publishes the report', async () => {
  const { ledger, repo } = crew();
  const wait = clock();
  const start = Date.now();
  const run = scan(() => ({}));
  const connect = vi.fn(() => ({ repo, sonar: fakeSonar(), tools: { run } }));
  const report = vi.fn().mockRejectedValueOnce(new Error('report interrupted')).mockResolvedValue(undefined);
  const runtime = { connect, ai, wait, report };
  wait.mockImplementationOnce(async () => { throw new Error('interrupted'); });
  await expect(runShift(ledger, { repo: cache, hours: '0.5' }, runtime)).rejects.toThrow('interrupted');
  const { shift } = openShift(ledger, [], 1);
  expect(shift.wake).toBe(start + 20 * minute);
  await expect(runShift(ledger, { repo: checkout }, runtime)).rejects.toThrow('still open');
  await wait(8 * minute);
  wait.mockClear();
  await expect(runShift(ledger, { hours: '9' }, runtime)).rejects.toThrow('report interrupted');
  expect(wait.mock.calls.flat()).toEqual([12 * minute, 10 * minute]);
  const resumed = await runShift(ledger, {}, runtime);
  expect(resumed).toMatchObject({ id: shift.id, ends: start + 30 * minute, targets: [cache] });
  expect(connect.mock.calls).toEqual([[cache], [cache]]);
  expect(openShift(ledger, [], 100).resumed).toBe(false);
});

test('a pending fork draft is rechecked on wake and refreshed without starting another job', async () => {
  const { ledger, repo } = crew();
  ledger.enqueue({ repo, dep: 'picocolors', from: '1.1.0', to: '1.1.1', risk: 1 });
  const [job] = ledger.jobs(repo);
  const pull = { number: 12, fork: 'dev/example', revision: 'abc', url: 'draft' };
  const gate = { status: 'unchecked', pending: true, issues: [], detail: 'pending' };
  ledger.finish(ledger.start(job.id, 'inspect'), { fit: { ok: true, reason: 'ok' }, gate, passes: 3, rounds: 0, pull }, 'inspected');
  ledger.finish(ledger.start(job.id, 'report'), { verdict: 'HOLD', reason: 'pending' }, 'reported');
  const wait = clock();
  const check = vi.fn().mockResolvedValueOnce(gate).mockResolvedValue({ status: 'passed', issues: [], detail: 'OK' });
  const fork = { publish: vi.fn(), comment: vi.fn() };
  const run = scan(() => ({ picocolors: { current: '1.1.0', latest: '1.1.1' } }));
  const connect = () => ({ repo, sonar: { check }, tools: { run, fork } });
  const report = vi.fn(async (_ledger: Ledger, jobs: Job[]) => { expect(jobs).toMatchObject([{ id: job.id, verdict: 'SHIP' }]); });
  await runShift(ledger, { repo: checkout, hours: '0.75' }, { connect, ai, wait, report });
  expect(check).toHaveBeenCalledTimes(2);
  expect(fork.publish).not.toHaveBeenCalled();
  expect(fork.comment).toHaveBeenCalledTimes(1);
  expect(ledger.attempt(job.id, 'read')).toBeUndefined();
  expect(report).toHaveBeenCalledTimes(1);
});

test('all targets are scouted before dispatch; budget exhaustion leaves other repositories in the report', async () => {
  const { ledger, repo } = crew();
  const repos = [repo, crew().repo, crew().repo];
  let stopped = false;
  const connect = vi.fn((path: string) => {
    const run = scan(() => ({ picocolors: { current: '1.1.0', latest: '1.1.1' } }));
    return { repo: repos[targets().indexOf(path)], sonar: fakeSonar(), tools: { run } };
  });
  const report = vi.fn(async (_ledger: Ledger, jobs: Job[]) => {
    expect(jobs.map(job => job.repo)).toEqual(repos);
    expect(jobs.map(job => job.state)).toEqual(['reported', 'queued', 'queued']);
  });
  const shift = await runShift(ledger, {}, { connect, report, ai: {
    ask: async () => { stopped = true; return ''; }, stopped: () => stopped,
  } });
  expect(shift.ends - shift.started).toBe(6.5 * 60 * minute);
  expect(report).toHaveBeenCalledTimes(1);
});
