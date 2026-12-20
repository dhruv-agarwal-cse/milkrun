import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import type { Job, Ledger } from './store.ts';

export interface Shift {
  id: string;
  started: number;
  ends: number;
  targets: string[];
  wake: number | null;
}

export const shiftContext = new AsyncLocalStorage<Shift>();

export class ShiftEnded extends Error {}

export function shiftDeadline() {
  return shiftContext.getStore()?.ends ?? Infinity;
}

export function duration(hours = '6.5') {
  const ms = Math.round(Number(hours) * 3_600_000);
  if (!Number.isSafeInteger(ms) || ms <= 0 || !Number.isFinite(new Date(Date.now() + ms).getTime())) {
    throw new Error('--hours must be a positive, finite duration');
  }
  return ms;
}

export function openShift(ledger: Ledger, targets: string[], ms: number) {
  const { db } = ledger;
  const now = Date.now();
  const id = randomUUID();
  // The partial unique index also covers simultaneous first starts. An expired
  // but unclosed shift still needs its report before another can begin.
  db.prepare(`INSERT INTO shifts(id,started,ends,targets) VALUES(?,?,?,?) ON CONFLICT DO NOTHING`)
    .run(id, now, now + ms, JSON.stringify(targets));
  const row = db.prepare('SELECT * FROM shifts WHERE closed IS NULL').get()!;
  const shift: Shift = { id: String(row.id), started: Number(row.started), ends: Number(row.ends),
    targets: JSON.parse(String(row.targets)), wake: row.wake === null ? null : Number(row.wake) };
  return { shift, resumed: shift.id !== id };
}

export function includeJobs(ledger: Ledger, shift: Shift, jobs: Job[]) {
  ledger.db.prepare('INSERT OR IGNORE INTO shift_jobs(shift,job) SELECT ?, value FROM json_each(?)')
    .run(shift.id, JSON.stringify(jobs.map(job => job.id)));
}

export function shiftJobs(ledger: Ledger, id: string) {
  return ledger.db.prepare(`SELECT jobs.* FROM shift_jobs JOIN jobs ON job=jobs.id
    WHERE shift=? ORDER BY shift_jobs.rowid`).all(id) as unknown as Job[];
}

export function closeShift(ledger: Ledger, shift: Shift) {
  ledger.db.prepare('UPDATE shifts SET closed=? WHERE id=? AND closed IS NULL').run(Date.now(), shift.id);
}
