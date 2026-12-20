import { shiftDeadline } from '../ledger/shift.ts';
import type { Job, Ledger } from '../ledger/store.ts';
import { command, type Command } from '../tools/command.ts';
import type { Pull } from '../tools/fork.ts';
import { scanTimeout, unchecked, type Gate, type Sonar } from '../tools/sonar.ts';
import { branch, checkpoint, tree } from '../tools/worktree.ts';
import { once } from './foreman.ts';
import { refit, type Fit, type Tools } from './fitter.ts';

export interface Inspection { fit: Fit; passes: number; gate: Gate; rounds: number; pull?: Pull }

async function testThree(ledger: Ledger, job: Job, round: number, run: Command) {
  let passes = 0;
  for (let i = 1; i <= 3; i++) {
    const result = await once(ledger, job, {
      role: 'Inspector', name: `tests:${round}:${i}`,
      run: async () => run(tree(ledger, job), 'npm', ['test']),
    });
    if (result.ok) passes++;
  }
  return passes;
}

export async function inspect(ledger: Ledger, job: Job, sonar: Sonar, tools: Tools = {}): Promise<Inspection> {
  let fit = ledger.result<Fit>(job.id, 'fit');
  if (!fit) throw new Error('Missing fit result');
  let gate = unchecked('fit unsuccessful');
  let passes = 0;
  let rounds = 0;
  let pull: Pull | undefined;
  while (fit.ok) {
    passes = await testThree(ledger, job, rounds, tools.run ?? command);
    const save = async () => checkpoint(tree(ledger, job), job, tools.run ?? command);
    const revision = await once(ledger, job, { role: 'Fitter', name: `revision:${rounds}`, run: save, reconcile: save });
    if (!revision.ok) return { fit, passes, rounds, gate: unchecked('could not checkpoint verified worktree') };
    const dir = tree(ledger, job);
    const fork = tools.fork;
    if (fork) {
      const publish = async () => {
        try { return fork.publish(job, dir, revision.output.trim(), passes); } catch { return null; }
      };
      const result = await once(ledger, job, { role: 'Inspector', name: `draft:${rounds}`, run: publish, reconcile: publish });
      if (!result) return { fit, passes, rounds, gate: unchecked('fork identity, push or draft PR failed') };
      pull = result;
    }
    const deadline = await once(ledger, job, { role: 'Inspector', name: `deadline:${rounds}`, run: async () => Date.now() + scanTimeout });
    const scan = async () => {
      try {
        return await sonar.check({ dir, branch: branch(job), round: rounds, pull, deadline: Math.min(deadline, shiftDeadline()) });
      } catch {
        return unchecked('Sonar task or API failure');
      }
    };
    gate = await once(ledger, job, { role: 'Inspector', name: `gate:${rounds}`, run: scan, reconcile: scan });
    if (!gate.issues.length || rounds >= 2) break;
    rounds++;
    fit = await refit(ledger, job, tools, `sonar${rounds}`, gate.issues.join('\n'));
  }
  return { fit, passes, gate, rounds, pull };
}
