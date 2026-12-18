import type { Job } from '../ledger/store.ts';
import type { Inspection } from './inspector.ts';

export interface Verdict { verdict: NonNullable<Job['verdict']>; reason: string }

export function decide(job: Job, { fit, passes, gate }: Inspection): Verdict {
  if (fit.peer) return { verdict: 'SKIP', reason: 'Retry when peer dependencies support this version.' };
  const reasons: string[] = [];
  if (!fit.ok) reasons.push(fit.reason);
  if (fit.ok && passes !== 3) reasons.push(`${passes}/3 tests passed: ${passes ? 'flaky' : 'reproducible failure'}`);
  if (gate.status !== 'passed') reasons.push(gate.detail);
  if (gate.issues.length) reasons.push(`New issues: ${gate.issues.join('; ')}`);
  if (job.risk === 3 && !fit.migrated) reasons.push('Major upgrade: API compatibility unverified');
  if (reasons.length) return { verdict: 'HOLD', reason: reasons.join('; ') };
  return { verdict: 'SHIP', reason: `3/3 tests passed; ${gate.detail}; ${fit.reason}` };
}
