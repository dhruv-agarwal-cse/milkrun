import type { Job, Ledger } from '../ledger/store.ts';
import { log } from '../ledger/log.ts';
import { openCrew } from '../omega.ts';

export interface Step<T = unknown> {
  name: string;
  role: string;
  state?: string;
  run: (job: Job, attempt: number) => Promise<T>;
  reconcile?: (job: Job, attempt: number) => Promise<T | undefined>;
}

export async function once<T>(ledger: Ledger, job: Job, step: Step<T>): Promise<T> {
  const { name, role, state } = step;
  const last = ledger.attempt(job.id, name);
  if (last?.state === 'done') return JSON.parse(last.result);
  if (last?.state === 'started') {
    const actual = await step.reconcile?.(job, last.attempt_id);
    if (actual !== undefined) {
      ledger.finish(last.attempt_id, actual, state);
      log(role, job.id, name, 'reconciled', `attempt ${last.attempt_id}`);
      return actual;
    }
    ledger.fail(last.attempt_id);
  }
  const id = ledger.start(job.id, name);
  log(role, job.id, name, 'started', `attempt ${id}`);
  const result = await step.run(job, id);
  ledger.finish(id, result, state);
  log(role, job.id, name, 'done', `attempt ${id}`);
  return result;
}

export async function foreman(ledger: Ledger, repo: string, steps: Step[], stopped = () => false) {
  const jobs = ledger.jobs(repo);
  const completed = jobs.filter(job => job.state === 'reported').length;
  const crew = await openCrew(ledger.root);
  try {
    for (const job of jobs) {
      if (job.state === 'queued' && !ledger.attempt(job.id, steps[0].name) && stopped()) break;
      if (job.state !== 'reported') await resume(job);
      await crew.complete(job);
    }
  } finally {
    crew.close();
  }

  async function resume(job: Job) {
    const next = steps.find(step => ledger.attempt(job.id, step.name)?.state !== 'done');
    if (next && (job.state !== 'queued' || ledger.attempt(job.id, next.name))) {
      log('Foreman', job.id, next.name, 'resume',
        `RESUMED job ${job.id} at step ${next.name}; skipped ${completed} completed jobs`);
    }
    for (const step of steps) {
      await once(ledger, job, { ...step, run: (_, id) => crew.dispatch(job, step, id) });
    }
  }
}
