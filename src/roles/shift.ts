import { setTimeout as sleep } from 'node:timers/promises';
import type { Agents } from '../agents.ts';
import { log } from '../ledger/log.ts';
import { closeShift, duration, includeJobs, openShift, shiftContext, shiftJobs, type Shift } from '../ledger/shift.ts';
import { queue, type Ledger } from '../ledger/store.ts';
import { writeReport } from '../report/write.ts';
import type { Sonar } from '../tools/sonar.ts';
import { targets } from '../tools/targets.ts';
import { runCrew } from './crew.ts';
import type { Tools } from './fitter.ts';
import { pendingDraft, recheck } from './recheck.ts';
import { scout } from './scout.ts';

interface Station { repo: string; upstream?: string; sonar: Sonar; tools: Tools }
interface Runtime {
  ai: Agents;
  connect(path: string): Station;
  wait?: (ms: number) => Promise<void>;
  report?: typeof writeReport;
}

const interval = 20 * 60_000;

function discover(ledger: Ledger, shift: Shift, connect: Runtime['connect']) {
  const stations = new Map<string, Station>();
  for (const path of shift.targets) {
    if (Date.now() >= shift.ends) break;
    try {
      const station = connect(path);
      const { repo, upstream, tools } = station;
      stations.set(repo, station);
      if (shift.wake !== 0 && Date.now() < shift.ends) scout(ledger, repo, tools.run, upstream);
    } catch {
      log('Scout', 0, 'discover', 'failed', `Cannot scan ${path}; retrying at next idle check`);
    }
  }
  return stations;
}

async function work(ledger: Ledger, shift: Shift, runtime: Runtime) {
  const stations = discover(ledger, shift, runtime.connect);
  const groups = [...stations.keys()].map(repo => ledger.jobs(repo));
  const jobs = queue(groups);
  const pending = groups.flat().filter(job => pendingDraft(ledger, job));
  includeJobs(ledger, shift, [...jobs, ...pending]);
  if (shift.wake !== 0) {
    for (const job of pending) {
      if (Date.now() >= shift.ends) return;
      const { sonar, tools } = stations.get(job.repo)!;
      if (tools.fork) await recheck(ledger, job, sonar, tools.fork);
    }
    saveWake(ledger, shift, 0);
  }
  for (const job of jobs) {
    if (Date.now() >= shift.ends || runtime.ai.stopped()) break;
    const { sonar, tools } = stations.get(job.repo)!;
    await runCrew(ledger, job, sonar, tools, runtime.ai);
  }
}

// NULL: initial scan; 0: resume a scouted queue; timestamp: resume an idle wait.
function saveWake(ledger: Ledger, shift: Shift, wake: number) {
  ledger.db.prepare('UPDATE shifts SET wake=? WHERE id=?').run(wake, shift.id);
  shift.wake = wake;
}

async function schedule(ledger: Ledger, shift: Shift, runtime: Runtime) {
  const active = () => Date.now() < shift.ends && !runtime.ai.stopped();
  const wait = runtime.wait ?? sleep;
  while (active()) {
    if (shift.wake && shift.wake > Date.now()) {
      await wait(shift.wake - Date.now());
      continue;
    }
    await work(ledger, shift, runtime);
    if (!active()) break;
    saveWake(ledger, shift, Math.min(shift.ends, Date.now() + interval));
    log('Foreman', 0, 'queue', 'idle', `Idle check: queue empty; next wake ${new Date(shift.wake!).toISOString()}`);
  }
}

export async function runShift(ledger: Ledger, options: { repo?: string; hours?: string }, runtime: Runtime) {
  const selected = targets(options.repo);
  const { shift, resumed } = openShift(ledger, selected, duration(options.hours));
  if (options.repo && (shift.targets.length !== 1 || shift.targets[0] !== selected[0])) {
    throw new Error(`Shift ${shift.id} is still open with different targets. Resume with npm start.`);
  }
  await shiftContext.run(shift, async () => {
    log('Foreman', 0, 'shift', resumed ? 'resume' : 'started',
      `${shift.id} ends ${new Date(shift.ends).toISOString()}; ${shift.targets.join(', ')}`);
    await schedule(ledger, shift, runtime);
    const jobs = shiftJobs(ledger, shift.id);
    await (runtime.report ?? writeReport)(ledger, jobs, runtime.ai);
    log('Clerk', 0, 'publish', 'done', `${jobs.filter(job => job.state === 'reported').length} verdicts for ${jobs.length} jobs`);
    closeShift(ledger, shift);
  });
  return shift;
}
