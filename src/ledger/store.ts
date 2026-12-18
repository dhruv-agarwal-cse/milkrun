import { mkdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

export interface Update { repo: string; dep: string; from: string; to: string; risk: number }
export interface Job extends Update {
  id: number;
  state: string;
  verdict: 'HOLD' | 'SHIP' | 'SKIP' | null;
}

export class Ledger {
  readonly db: DatabaseSync;

  readonly root: string;

  constructor(root = '.milkrun') {
    this.root = root;
    mkdirSync(root, { recursive: true });
    this.db = new DatabaseSync(`${root}/ledger.db`);
    this.db.exec(`PRAGMA journal_mode=WAL;
      PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS jobs (
        id INTEGER PRIMARY KEY, repo TEXT NOT NULL, dep TEXT NOT NULL,
        "from" TEXT NOT NULL, "to" TEXT NOT NULL, risk INTEGER NOT NULL,
        state TEXT NOT NULL DEFAULT 'queued', verdict TEXT, UNIQUE(repo,dep,"from","to"));
      CREATE TABLE IF NOT EXISTS steps (
        attempt_id INTEGER PRIMARY KEY, job INTEGER REFERENCES jobs(id), step TEXT NOT NULL,
        state TEXT NOT NULL CHECK(state IN ('started','done','failed')), result TEXT,
        started TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, finished TEXT);
      CREATE UNIQUE INDEX IF NOT EXISTS active ON steps(job,step) WHERE state != 'failed';`);
  }

  enqueue({ repo, dep, from, to, risk }: Update) {
    this.db.prepare('INSERT OR IGNORE INTO jobs(repo,dep,"from","to",risk) VALUES(?,?,?,?,?)')
      .run(repo, dep, from, to, risk);
  }

  jobs(repo: string): Job[] {
    return this.db.prepare('SELECT * FROM jobs WHERE repo=? ORDER BY risk DESC,id').all(repo) as unknown as Job[];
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

  finish(id: number, result: unknown, state?: string) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare("UPDATE steps SET state='done',result=?,finished=CURRENT_TIMESTAMP WHERE attempt_id=?")
        .run(JSON.stringify(result), id);
      if (state) this.db.prepare(`UPDATE jobs SET state=?, verdict=json_extract(s.result,'$.verdict')
        FROM steps s WHERE jobs.id=s.job AND s.attempt_id=?`).run(state, id);
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
}
