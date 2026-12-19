import type { Agents } from '../agents.ts';
import { readUpdate, type Reading } from './reader.ts';
import type { Job, Ledger } from '../ledger/store.ts';
import type { Sonar } from '../tools/sonar.ts';
import { decide } from './clerk.ts';
import { fit, type Tools } from './fitter.ts';
import { foreman, once } from './foreman.ts';
import { inspect, type Inspection } from './inspector.ts';

export function runCrew(ledger: Ledger, target: string | Job, sonar: Sonar, tools: Tools, ai: Agents) {
  return foreman(ledger, target, [
    { name: 'read', state: 'read', role: 'Reader', run: job => readUpdate(ledger, job, ai, tools.run) },
    { name: 'fit', state: 'fitted', role: 'Fitter', run: job => fit(ledger, job, tools) },
    { name: 'inspect', state: 'inspected', role: 'Inspector', run: job => inspect(ledger, job, sonar, tools) },
    { name: 'report', state: 'reported', role: 'Clerk', run: async job => {
      const inspection = ledger.result<Inspection>(job.id, 'inspect');
      if (!inspection) throw new Error('Cannot report without inspection');
      const verdict = decide(job, inspection, ledger.result<Reading>(job.id, 'read'));
      const { pull } = inspection;
      const fork = tools.fork;
      if (pull && fork) {
        const post = async () => {
          try { fork.comment(job, pull, verdict, inspection); return true; } catch { return false; }
        };
        const posted = await once(ledger, job, { name: 'comment', role: 'Clerk', run: post, reconcile: post });
        if (!posted) verdict.reason += '; verdict comment could not be posted';
      }
      return verdict;
    } },
  ], ai.stopped);
}
