import { expect, test, vi } from 'vitest';
import { queue } from '../src/ledger/store.ts';
import { log } from '../src/ledger/log.ts';
import { parseBot } from '../src/tools/bots.ts';
import type { Command } from '../src/tools/command.ts';
import { scout } from '../src/roles/scout.ts';
import { crew } from './crew.ts';

vi.mock('../src/ledger/log.ts', () => ({ log: vi.fn() }));

test('npm exit 1 queues unique direct runtime and development jobs in patch, minor, major order', () => {
  const { ledger, repo } = crew();
  const scan = () => ({ ok: false, code: 1, output: JSON.stringify({
    picocolors: { current: '1.1.0', latest: '1.1.1' },
    nanoid: { current: '5.1.16', latest: '5.2.0' },
    'date-fns': { current: '2.30.0', latest: '4.4.0' },
    typescript: { current: '5.9.3', latest: '7.1.2' },
    transitive: { current: '1.0.0', latest: '2.0.0' },
  }) });
  scout(ledger, repo, scan);
  const jobs = scout(ledger, repo, scan);
  expect(jobs.map(job => job.dep)).toEqual(['picocolors', 'nanoid', 'date-fns', 'typescript']);
  expect(jobs.map(job => job.risk)).toEqual([1, 2, 3, 3]);
});

test('bot metadata survives npm deduplication and repeated scans; security patches precede other PRs', () => {
  const { ledger, repo } = crew();
  const upstream = 'org/sample';
  const scan: Command = (_, program, args) => {
    if (program === 'npm') return { ok: false, code: 1, output: JSON.stringify({
      picocolors: { current: '1.1.0', latest: '1.1.1' },
      nanoid: { current: '5.1.16', latest: '5.2.0' },
      'date-fns': { current: '2.30.0', latest: '4.4.0' },
    }) };
    expect(args).toEqual(expect.arrayContaining(['pr', 'list', '--repo', upstream, '--state', 'open']));
    const dependabot = args.includes('app/dependabot');
    const number = dependabot ? 123 : 45;
    const title = dependabot ? '[security] Bump picocolors from 1.1.0 to 1.1.1' : 'fix(deps): update dependency date-fns to v4';
    return { ok: true, output: JSON.stringify([{ number, title, files: [{ path: 'package.json' }], headRefName: 'bot', url: `https://github.com/${upstream}/pull/${number}` }]) };
  };
  scout(ledger, repo, scan, upstream);
  const jobs = scout(ledger, repo, scan, upstream);
  expect(jobs.map(job => job.dep)).toEqual(['picocolors', 'date-fns', 'nanoid']);
  expect(jobs[1].source).toMatch(/pull\/45$/);
  expect(jobs[0]).toMatchObject({ security: 1, source: expect.stringMatching(/pull\/123$/) });
});

test('queue alternates targets within each tier and resumes unfinished work first', () => {
  const { ledger } = crew();
  function add(repo: string, dep: string, risk: number, source?: string, security = 0) {
    ledger.enqueue({ repo, dep, risk, source, security, from: '1', to: '2' });
  }
  add('a', 'major', 3);
  add('a', 'a1', 1);
  add('a', 'a2', 1);
  add('b', 'b1', 1);
  add('c', 'c1', 1);
  add('b', 'minor', 2);
  add('a', 'bot', 3, 'pr');
  add('c', 'security', 3, 'pr', 1);
  const next = () => queue(['a', 'b', 'c'].map(repo => ledger.jobs(repo)));
  expect(next().map(job => job.dep)).toEqual(['security', 'bot', 'a1', 'b1', 'c1', 'a2', 'minor', 'major']);
  ledger.finish(ledger.start(next()[0].id, 'report'), { verdict: 'HOLD' }, 'reported');
  ledger.finish(ledger.start(next().at(-1)!.id, 'read'), {}, 'read');
  expect(next().map(job => job.dep)).toEqual(['major', 'bot', 'a1', 'b1', 'c1', 'a2', 'minor']);
});

test('workflow-only, grouped and ambiguous bot PRs cannot supply upgrade evidence', () => {
  const { ledger, repo } = crew();
  const upstream = 'org/sample';
  const workflow = '.github/workflows/check.yml';
  const pr = (number: number, title: string, files: string[]) => ({ number, title, headRefName: 'bot',
    url: `https://github.com/${upstream}/pull/${number}`, files: files.map(path => ({ path })) });
  const title = 'Bump typescript from 5.9.3 to 6.0.0';
  const run: Command = (_, program, args) => {
    if (program === 'npm') return { ok: true, output: '{}' };
    expect(args[args.indexOf('--json') + 1].split(',')).toContain('files');
    return { ok: true, output: JSON.stringify([
      pr(1, title, [workflow, '.github/workflows/test.yaml']),
      pr(2, `${title} and vitest to 5.0.0`, ['package.json']),
      pr(3, `${title} in the tooling group`, ['package.json']),
      pr(4, 'Update dependency typescript to v6.0.1', [workflow, 'package-lock.json']),
    ]) };
  };
  expect(scout(ledger, repo, run, upstream)).toMatchObject([{ dep: 'typescript', to: '6.0.1', source: expect.stringMatching(/pull\/4$/) }]);
});

test('scoped titles must describe one installed package and the exact old version', () => {
  const versions = { '@acme/lib': { current: '1.0.0' } };
  const parse = (title: string) => parseBot({ number: 5, title, headRefName: 'renovate/security', url: 'pr' }, versions);
  expect(parse('Bump @acme/lib from 1.0.0 to 1.1.0')).toMatchObject({ dep: '@acme/lib', security: 1 });
  expect(parse('Update dependency @acme/lib to v1.2.0')).toMatchObject({ from: '1.0.0', to: '1.2.0' });
  expect(parse('Bump @acme/lib from 0.8.0 to 1.1.0')).toBeUndefined();
  expect(parse('Update all non-major dependencies')).toBeUndefined();
});

test('unavailable bot discovery keeps npm jobs without inventing PR evidence', () => {
  const { ledger, repo } = crew();
  const run: Command = (_, program) => program === 'gh' ? { ok: false, output: 'offline' } :
    { ok: false, code: 1, output: JSON.stringify({ nanoid: { current: '5.1.16', latest: '6.0.2' } }) };
  expect(scout(ledger, repo, run, 'org/sample')).toMatchObject([{ dep: 'nanoid', source: null }]);
});

test('missing and non-stable versions are logged per package without losing valid jobs', () => {
  const { ledger, repo } = crew();
  const output = JSON.stringify({
    picocolors: { latest: '1.1.1' }, nanoid: { current: '5.0.0', latest: '6.0.0-rc.1' },
    typescript: null, 'date-fns': { current: '2.30.0', latest: '4.4.0' },
  });
  expect(scout(ledger, repo, () => ({ ok: false, code: 1, output }))).toMatchObject([{ dep: 'date-fns' }]);
  for (const dep of ['picocolors', 'nanoid', 'typescript']) {
    expect(log).toHaveBeenCalledWith('Scout', 0, 'outdated', 'skipped', expect.stringContaining(`${dep} has a missing or non-stable`));
  }
});

test('npm errors cannot pass as empty scans', () => {
  const { ledger, repo } = crew();
  expect(() => scout(ledger, repo, () => ({ ok: false, code: 1, output: '{"error":{}}' }))).toThrow('registry');
});
