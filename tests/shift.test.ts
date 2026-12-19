import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from 'vitest';
import { closeShift, duration, includeJobs, openShift, shiftJobs } from '../src/ledger/shift.ts';
import { Ledger } from '../src/ledger/store.ts';
import { crew } from './crew.ts';

test('shift durations accept fractional hours and reject invalid deadlines', () => {
  expect(duration()).toBe(6.5 * 3_600_000);
  expect(duration('0.05')).toBe(180_000);
  for (const hours of ['-1', '0', '', 'NaN', 'Infinity', '1e30', '6h']) expect(() => duration(hours)).toThrow('--hours');
});

test('CLI restart after expiry publishes the original shift without touching any targets', () => {
  const { repo, ledger } = crew();
  const { shift } = openShift(ledger, ['fixtures/sample-app'], 1000);
  ledger.db.exec('UPDATE shifts SET ends=0');
  ledger.enqueue({ repo, dep: 'pending', from: '1', to: '2', risk: 3 });
  includeJobs(ledger, shift, ledger.jobs(repo));
  const result = spawnSync(process.execPath, [resolve('src/main.ts'), '--hours', '0.01'], { cwd: repo, encoding: 'utf8', timeout: 8000 });
  expect(result.status, result.stderr).toBe(0);
  const key = `shift-${shift.id}`;
  expect(readdirSync(`${repo}/runs`).sort()).toEqual([`${key}.jsonl`, `${key}.md`]);
  expect(readFileSync(`${repo}/runs/${key}.md`, 'utf8')).toContain('shift resume');
  expect(readFileSync(`${repo}/reports/${key}.md`, 'utf8')).toContain('not reached this shift');
  expect(ledger.db.prepare('SELECT id FROM shifts WHERE closed IS NOT NULL').all()).toEqual([{ id: shift.id }]);
  expect(ledger.db.prepare('SELECT * FROM steps').all()).toHaveLength(0);
});

test('a reopened ledger preserves scope, id and deadline until explicitly closed, even after expiry', () => {
  const { ledger, repo } = crew();
  const { shift, resumed } = openShift(ledger, [repo], duration());
  expect(resumed).toBe(false);
  expect(shift.ends - shift.started).toBe(duration());
  ledger.enqueue({ repo, dep: 'dep', risk: 1, from: '1', to: '2' });
  includeJobs(ledger, shift, ledger.jobs(repo));
  const other = new Ledger(ledger.root);
  try {
    expect(openShift(other, ['other'], 1)).toEqual({ shift, resumed: true });
    includeJobs(other, shift, other.jobs(repo));
    expect(shiftJobs(other, shift.id)).toHaveLength(1);
    other.db.exec('UPDATE shifts SET ends=0');
    expect(openShift(other, ['other'], 100)).toMatchObject({ shift: { id: shift.id, ends: 0 }, resumed: true });
    closeShift(other, shift);
    const next = openShift(other, ['other'], 100).shift;
    expect(next.id).not.toBe(shift.id);
    expect(shiftJobs(other, next.id)).toEqual([]);
  } finally { other.db.close(); }
});
