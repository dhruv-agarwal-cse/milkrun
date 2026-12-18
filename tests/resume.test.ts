import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, test } from 'vitest';

test.each(['before', 'after'])('SIGKILL %s the effect never repeats completed work', async when => {
  mkdirSync('.milkrun', { recursive: true });
  const cwd = mkdtempSync('.milkrun/test-');
  const run = (mode: string) => spawnSync(process.execPath, [resolve('tests/dummy.ts'), mode], { cwd, encoding: 'utf8' });
  try {
    const killed = run(when);
    expect(killed.signal, killed.stderr).toBe('SIGKILL');
    const { SqliteDurableRunStore } = await import('@future-agi/omega-core');
    const runs = await SqliteDurableRunStore.open(`${cwd}/.milkrun/omega.db`);
    const interrupted = (await runs.list()).find(record => record.metadata?.job === 2);
    expect(interrupted?.status).toBe('running');
    const restarted = run('resume');
    expect(restarted.status, restarted.stderr).toBe(0);
    expect((await runs.get(interrupted!.id))?.status).toBe('succeeded');
    expect(await runs.list()).toHaveLength(3);
    runs.close();
    for (const id of [1, 2, 3]) {
      for (const step of ['read', 'fit', 'inspect', 'report']) {
        expect(readFileSync(`${cwd}/${id}-${step}`, 'utf8')).toBe('x');
      }
    }
    const db = new DatabaseSync(`${cwd}/.milkrun/ledger.db`);
    expect(db.prepare("SELECT * FROM jobs WHERE state='reported' AND verdict='HOLD'").all()).toHaveLength(3);
    expect(db.prepare("SELECT * FROM steps WHERE state='failed'").all()).toHaveLength(when === 'before' ? 1 : 0);
    db.close();
    const log = readdirSync(`${cwd}/runs`).map(file => readFileSync(`${cwd}/runs/${file}`, 'utf8')).join('');
    expect(log).toContain('RESUMED job 2 at step inspect; skipped 1 completed jobs');
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
