import type { Agents } from '../agents.ts';
import { readUpdate, type Reading } from './reader.ts';
import type { Ledger } from '../ledger/store.ts';
import type { Sonar } from '../tools/sonar.ts';
import { decide } from './clerk.ts';
import { fit, type Tools } from './fitter.ts';
import { foreman } from './foreman.ts';
import { inspect, type Inspection } from './inspector.ts';

export function runCrew(ledger: Ledger, repo: string, sonar: Sonar, tools: Tools, ai: Agents) {
  return foreman(ledger, repo, [
    { name: 'read', state: 'read', role: 'Reader', run: job => readUpdate(ledger, job, ai, tools.run) },
    { name: 'fit', state: 'fitted', role: 'Fitter', run: job => fit(ledger, job, tools) },
    { name: 'inspect', state: 'inspected', role: 'Inspector', run: job => inspect(ledger, job, sonar, tools) },
    { name: 'report', state: 'reported', role: 'Clerk', run: async job => {
      const inspection = ledger.result<Inspection>(job.id, 'inspect');
      if (!inspection) throw new Error('Cannot report without inspection');
      return decide(job, inspection, ledger.result<Reading>(job.id, 'read'));
    } },
  ], ai.stopped);
}
