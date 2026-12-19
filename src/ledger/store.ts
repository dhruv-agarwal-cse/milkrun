import { mkdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

export interface Update { repo: string; dep: string; from: string; to: string; risk: number; source?: string | null; security?: number }
export interface Job extends Update {
  id: number;
  state: string;
  verdict: 'HOLD' | 'SHIP' | 'SKIP' | null;
}

function priority(job: Job) {
  if (job.source) return job.security ? 0 : 1;
  return 1 + job.risk;
}

// Take one job per repository per pass within each priority tier.
export function queue(groups: Job[][]) {
  const ranked = groups.flatMap(jobs => {
    const counts = new Map<number, number>();
    return jobs.filter(job => job.state !== 'reported').map(job => {
      const tier = job.state === 'queued' ? priority(job) : -1;
      const turn = counts.get(tier) ?? 0;
      counts.set(tier, turn + 1);
      return { job, tier, turn };
    });
  });
  return ranked.sort((a, b) => a.tier - b.tier || a.turn - b.turn).map(item => item.job);
}

export class Ledger {
  readonly db: DatabaseSync;

  readonly root: string;

  constructor(root = '.milkrun', { readOnly = false } = {}) {
    this.root = root;
    if (!readOnly) mkdirSync(root, { recursive: true });
    this.db = new DatabaseSync(`${root}/ledger.db`, { readOnly });
    if (readOnly) return;
    this.db.exec(`PRAGMA journal_mode=WAL;
      PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS morning_report (
        id INTEGER PRIMARY KEY CHECK(id=1), snapshot TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS jobs (
        id INTEGER PRIMARY KEY, repo TEXT NOT NULL, dep TEXT NOT NULL,
        "from" TEXT NOT NULL, "to" TEXT NOT NULL, risk INTEGER NOT NULL,
        state TEXT NOT NULL DEFAULT 'queued', verdict TEXT, UNIQUE(repo,dep,"from","to"));
      CREATE TABLE IF NOT EXISTS shifts (
        id TEXT PRIMARY KEY, started INTEGER NOT NULL, ends INTEGER NOT NULL, targets TEXT NOT NULL,
        wake INTEGER, closed INTEGER);
      CREATE UNIQUE INDEX IF NOT EXISTS one_open_shift ON shifts((1)) WHERE closed IS NULL;
      CREATE TABLE IF NOT EXISTS shift_jobs (
        shift TEXT REFERENCES shifts(id), job INTEGER REFERENCES jobs(id), PRIMARY KEY(shift,job));
      CREATE TABLE IF NOT EXISTS steps (
        attempt_id INTEGER PRIMARY KEY, job INTEGER REFERENCES jobs(id), step TEXT NOT NULL,
        state TEXT NOT NULL CHECK(state IN ('started','done','failed')), result TEXT,
        started TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, finished TEXT);
      CREATE UNIQUE INDEX IF NOT EXISTS active ON steps(job,step) WHERE state != 'failed';`);
    const columns = this.db.prepare('PRAGMA table_info(jobs)').all().map(row => row.name);
    if (!columns.includes('source')) this.db.exec('ALTER TABLE jobs ADD COLUMN source TEXT');
    if (!columns.includes('security')) this.db.exec('ALTER TABLE jobs ADD COLUMN security INTEGER NOT NULL DEFAULT 0');
  }

  enqueue({ repo, dep, from, to, risk, source = null, security = 0 }: Update) {
    this.db.prepare(`INSERT INTO jobs(repo,dep,"from","to",risk,source,security) VALUES(?,?,?,?,?,?,?)
      ON CONFLICT(repo,dep,"from","to") DO UPDATE SET
      source=COALESCE(excluded.source,jobs.source),security=MAX(jobs.security,excluded.security)`)
      .run(repo, dep, from, to, risk, source, security);
  }

  jobs(repo: string): Job[] {
    const jobs = this.db.prepare('SELECT * FROM jobs WHERE repo=? ORDER BY id').all(repo) as unknown as Job[];
    return jobs.sort((a, b) => priority(a) - priority(b));
  }

  attempt(job: number, step: string) {
    return this.db.prepare('SELECT * FROM steps WHERE job=? AND step=? ORDER BY attempt_id DESC LIMIT 1')
      .get(job, step) as { attempt_id: number; state: string; result: string } | undefined;
  }

  result<T>(job: number, step: string): T | undefined {
    const row = this.attempt(job, step);
    if (row?.state === 'done') return JSON.parse(row.result);
  }

  start(job: number, step: string) {
    return Number(this.db.prepare("INSERT INTO steps(job,step,state) VALUES(?,?,'started')")
      .run(job, step).lastInsertRowid);
  }

  fail(id: number) {
    this.db.prepare("UPDATE steps SET state='failed', finished=CURRENT_TIMESTAMP WHERE attempt_id=? AND state='started'").run(id);
  }

  refreshVerdict(job: number, inspection: unknown, report: { verdict: string; reason: string }) {
    this.transaction(() => {
      const replace = this.db.prepare("UPDATE steps SET result=? WHERE job=? AND step=? AND state='done'");
      replace.run(JSON.stringify(inspection), job, 'inspect');
      replace.run(JSON.stringify(report), job, 'report');
      this.db.prepare('UPDATE jobs SET verdict=? WHERE id=?').run(report.verdict, job);
    });
  }

  finish(id: number, result: unknown, state?: string) {
    this.transaction(() => {
      this.db.prepare("UPDATE steps SET state='done',result=?,finished=CURRENT_TIMESTAMP WHERE attempt_id=?")
        .run(JSON.stringify(result), id);
      if (state) this.db.prepare(`UPDATE jobs SET state=?, verdict=json_extract(s.result,'$.verdict')
        FROM steps s WHERE jobs.id=s.job AND s.attempt_id=?`).run(state, id);
    });
  }

  private transaction(write: () => void) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      write();
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
}
