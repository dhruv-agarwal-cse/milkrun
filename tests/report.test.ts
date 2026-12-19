import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from 'vitest';
import type { Ledger } from '../src/ledger/store.ts';
import { crew } from './crew.ts';

function runReport(repo: string) {
  copyFileSync('package.json', `${repo}/package.json`);
  symlinkSync(resolve('src/report'), `${repo}/src/report`, 'dir');
  return spawnSync('npm', ['run', 'report'], { cwd: repo, encoding: 'utf8', timeout: 10000 });
}

function reported(ledger: Ledger, dep: string) {
  ledger.enqueue({ repo: 'unavailable/checkout', dep, from: '1.0.0', to: '1.0.1', risk: 1 });
  const job = ledger.jobs('unavailable/checkout').find(item => item.dep === dep)!;
  const gate = { status: 'passed', issues: [], detail: 'OK' };
  const fit = { ok: true, reason: 'passed' };
  ledger.finish(ledger.start(job.id, 'inspect'), { fit, gate, passes: 3, rounds: 0 }, 'inspected');
  ledger.finish(ledger.start(job.id, 'report'), { verdict: 'SHIP', reason: 'verified' }, 'reported');
  return job;
}

test('npm run report uses the latest saved scope, date, prose and costs without touching the ledger', () => {
  const { repo, ledger } = crew();
  reported(ledger, 'old');
  const job = reported(ledger, 'current');
  ledger.enqueue({ repo, dep: 'queued', from: '2.0.0', to: '2.1.0', risk: 2 });
  mkdirSync(`${repo}/runs`);
  const date = new Date().toISOString().slice(0, 10);
  const log = `${repo}/runs/run-${date}.jsonl`;
  writeFileSync(log, '{"role":"Clerk","cost_usd":0.002}\n');
  const original = spawnSync(process.execPath, [resolve('tests/save-report.ts'), job.repo, String(job.id)], {
    cwd: repo, encoding: 'utf8',
  });
  expect(original.status, original.stderr).toBe(0);
  const md = `${repo}/reports/${date}.md`;
  const expected = readFileSync(md, 'utf8');
  writeFileSync(md, 'stale');
  writeFileSync(log, '');
  const changes = ledger.db.prepare('PRAGMA data_version');
  const before = changes.get();
  const run = runReport(repo);
  expect(run.status, run.stderr).toBe(0);
  expect(changes.get()).toEqual(before);
  expect(readFileSync(log, 'utf8')).toBe('');
  expect(readFileSync(md, 'utf8')).toBe(expected);
  expect(existsSync(`${repo}/.milkrun/omega.db`)).toBe(false);
  for (const extension of ['md', 'html']) {
    const text = readFileSync(`${repo}/reports/${date}.${extension}`, 'utf8');
    expect(text).toContain('One upgrade.');
    expect(text).toContain('SHIP — current');
    expect(text).toContain('$0.002000');
    expect(text).not.toContain('SHIP — old');
    expect(text).not.toContain('incomplete');
  }
});

test('earlier ledgers recover the most recent Clerk key and archived accounting', () => {
  const { repo, ledger } = crew();
  const old = reported(ledger, 'old');
  ledger.finish(ledger.start(old.id, `model:Clerk:2026-12-18:${old.id}`), '{}');
  const job = reported(ledger, 'upgrade');
  ledger.finish(ledger.start(job.id, `model:Clerk:2026-12-19:${job.id}`), '{"tonight":"Review the evidence."}');
  mkdirSync(`${repo}/runs/rehearsals`, { recursive: true });
  writeFileSync(`${repo}/runs/rehearsals/run-2026-12-19.jsonl`, '{"role":"Reader","cost_usd":0.12}\n');
  const run = runReport(repo);
  expect(run.status, run.stderr).toBe(0);
  expect(run.stdout).toContain('Review the evidence.');
  expect(run.stdout).toContain('Reader: 0.00s, $0.120000');
  expect(run.stdout).not.toContain('SHIP — old');
  expect(existsSync(`${repo}/reports/2026-12-19.html`)).toBe(true);
});

test('no report means no output and no job execution', () => {
  const { repo, ledger } = crew();
  ledger.enqueue({ repo, dep: 'pending', from: '1.0.0', to: '2.0.0', risk: 3 });
  const run = runReport(repo);
  expect(run.status).toBe(1);
  expect(run.stderr).toContain('No Morning Report');
  expect(ledger.jobs(repo)[0].state).toBe('queued');
  expect(existsSync(`${repo}/reports`)).toBe(false);
});
