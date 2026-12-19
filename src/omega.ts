import { runAgent, tool, SqliteDurableRunStore, SqliteOmegaDurableTaskJournalStore,
  type ModelProvider } from '@future-agi/omega-core';
import type { Job } from './ledger/store.ts';
import { ShiftEnded } from './ledger/shift.ts';
import type { Step } from './roles/foreman.ts';

// Deterministic tool routing is separate from Reader and Clerk model calls.
function dispatcher(name: string): ModelProvider {
  let sent = false;
  return {
    id: 'milkrun-local', supports: ['text'],
    async generate() {
      if (sent) return { content: 'done' };
      sent = true;
      return { content: '', toolCalls: [{ name, id: name, arguments: {} }] };
    },
  };
}

export async function openCrew(root: string) {
  const path = `${root}/omega.db`;
  const runs = await SqliteDurableRunStore.open(path);
  const store = await SqliteOmegaDurableTaskJournalStore.open(path);
  const records = new Map((await runs.list()).map(run => [run.metadata?.job, run]));

  async function record(job: Job) {
    const existing = records.get(job.id);
    if (existing) return existing;
    const run = await runs.create({
      agent: { id: 'foreman', name: 'Foreman', instructions: 'Dispatch ledger steps.', model: 'milkrun-local' },
      input: { input: job.dep }, metadata: { job: job.id }, status: 'running',
    });
    records.set(job.id, run);
    return run;
  }

  async function dispatch(job: Job, step: Step, attempt: number) {
    const { id: runId } = await record(job);
    const name = `step_${attempt}`;
    const provider = dispatcher(name);
    // Omega serializes tool errors. Preserve a cooperative pause across that boundary.
    let paused = false;
    const action = tool({ name, description: step.name, inputSchema: {},
      execute: async () => {
        try { return JSON.stringify(await step.run(job, attempt)); }
        catch (error) {
          if (!(error instanceof ShiftEnded)) throw error;
          paused = true;
          return 'null';
        }
      } });
    const result = await runAgent({ name: step.role, model: provider.id, tools: [action],
      instructions: `Execute ${step.name} once.` }, step.name, { providers: [provider],
      run: { sessionId: runId, journal: { store, runId, epochId: name } } });
    if (paused) throw new ShiftEnded();
    const output = result.toolResults[0];
    if (!output?.ok || typeof output.content !== 'string') throw new Error(output?.error ?? 'Omega dispatch failed');
    await runs.checkpoint(runId, { status: 'running', reason: step.name, metadata: { attempt } });
    return JSON.parse(output.content);
  }

  return {
    dispatch, record, store,
    async complete(job: Job) {
      const run = await record(job);
      if (run.status !== 'succeeded') await runs.update(run.id, { status: 'succeeded', endedAt: new Date().toISOString() });
    },
    close() { store.close(); runs.close(); },
  };
}
