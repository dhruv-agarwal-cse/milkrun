import { existsSync } from 'node:fs';
import { entries } from '../ledger/log.ts';
import { shiftJobs } from '../ledger/shift.ts';
import { Ledger, type Job } from '../ledger/store.ts';
import { parseProse } from '../roles/clerk.ts';
import { publish, summary, type Report } from './write.ts';

// Older ledgers stored the report date and ordered job IDs in the Clerk step key.
function previousReport(ledger: Ledger): Report | undefined {
  const last = ledger.db.prepare(`SELECT step, date(finished) AS day, result FROM steps
    WHERE state='done' AND (step LIKE 'model:Clerk:%' OR step='report') ORDER BY attempt_id DESC LIMIT 1`).get();
  if (!last) return;
  const clerk = /^model:Clerk:(\d{4}-\d{2}-\d{2}):([\d-]+)$/.exec(String(last.step));
  const date = clerk?.[1] ?? String(last.day);
  const ids = clerk ? clerk[2].split('-').map(Number) : ledger.db.prepare(`SELECT job FROM steps
    WHERE step='report' AND state='done' AND date(finished)=? ORDER BY attempt_id`).all(date).map(row => Number(row.job));
  const prose = clerk ? parseProse(JSON.parse(String(last.result))) : {};
  const log = entries(date);
  const stats = summary(log.length ? log : entries(date, 'runs/rehearsals'));
  return { date, ids, prose, stats, stopped: false };
}

function latest(ledger: Ledger) {
  const table = ledger.db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='morning_report'").get();
  const row = table && ledger.db.prepare('SELECT snapshot FROM morning_report WHERE id=1').get();
  const saved: Report | undefined = row && JSON.parse(String(row.snapshot));
  const shifts = ledger.db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='shifts'").get();
  const open = shifts && ledger.db.prepare('SELECT id FROM shifts WHERE closed IS NULL').get();
  if (open && saved?.date !== `shift-${open.id}`) {
    const date = `shift-${open.id}`;
    const jobs = shiftJobs(ledger, String(open.id));
    return publish(ledger, jobs, { date, ids: jobs.map(job => job.id), prose: {}, stats: summary(entries(date)), stopped: false });
  }
  const report = saved ?? previousReport(ledger);
  if (!report) throw new Error('No Morning Report has been recorded yet.');
  const jobs = ledger.db.prepare(`SELECT jobs.* FROM json_each(?) AS ids JOIN jobs ON jobs.id=ids.value
    ORDER BY ids.key`).all(JSON.stringify(report.ids)) as unknown as Job[];
  publish(ledger, jobs, report);
}

if (!existsSync('.milkrun/ledger.db')) throw new Error('No Milkrun ledger found.');
const ledger = new Ledger('.milkrun', { readOnly: true });
try {
  latest(ledger);
} finally {
  ledger.db.close();
}
