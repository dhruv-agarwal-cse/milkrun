import { log } from '../ledger/log.ts';
import { shiftDeadline } from '../ledger/shift.ts';
import type { Job, Ledger } from '../ledger/store.ts';
import type { Fork } from '../tools/fork.ts';
import type { Sonar } from '../tools/sonar.ts';
import { branch, tree } from '../tools/worktree.ts';
import { decide } from './clerk.ts';
import type { Inspection } from './inspector.ts';
import type { Reading } from './reader.ts';

export function pendingDraft(ledger: Ledger, job: Job) {
  if (job.state !== 'reported') return false;
  const saved = ledger.result<Inspection>(job.id, 'inspect');
  return Boolean(saved?.pull && saved.gate.pending);
}

export async function recheck(ledger: Ledger, job: Job, sonar: Sonar, fork: Fork) {
  const saved = ledger.result<Inspection>(job.id, 'inspect');
  if (job.state !== 'reported' || !saved?.pull || !saved.gate.pending) return;
  const { pull, rounds } = saved;
  try {
    const gate = await sonar.check({ dir: tree(ledger, job), branch: branch(job), round: rounds, pull,
      deadline: shiftDeadline(), singlePoll: true });
    log('Inspector', job.id, 'recheck', gate.status, gate.detail);
    if (gate.status === 'unchecked') return;
    const inspection = { ...saved, gate };
    const verdict = decide(job, inspection, ledger.result<Reading>(job.id, 'read'));
    if (verdict.verdict !== job.verdict) {
      // The fork checks a revision + verdict marker, including after a crash before the SQLite commit.
      fork.comment(job, pull, verdict, inspection);
      log('Clerk', job.id, 'verdict', 'updated', `${job.verdict} → ${verdict.verdict}`);
    }
    ledger.refreshVerdict(job.id, inspection, verdict);
  } catch {
    log('Inspector', job.id, 'recheck', 'failed', `Could not refresh draft #${pull.number}; will retry while idle`);
  }
}
