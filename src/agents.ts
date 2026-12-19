import { AnthropicMessagesProvider, OmegaSpendBudgetExceededError, runAgent } from '@future-agi/omega-core';
import { withCallBudget } from '@future-agi/omega-core/testing';
import config from '../milkrun.config.ts';
import type { Job, Ledger } from './ledger/store.ts';
import { log, remainingBudget } from './ledger/log.ts';
import { openCrew } from './omega.ts';
import { once } from './roles/foreman.ts';

type Role = 'Reader' | 'Clerk';
export interface Agents {
  ask(job: Job, role: Role, key: string, instructions: string, facts: string): Promise<string>;
  stopped(): boolean;
}

type Session = Awaited<ReturnType<typeof openCrew>>;
interface Request { role: Role; instructions: string; facts: string; budget: number; runId: string; key: string; store: Session['store'] }

async function generate({ role, instructions, facts, budget, runId, key, store }: Request) {
  const token = process.env.ANTHROPIC_API_KEY;
  if (!token) throw new Error('Missing Anthropic credentials');
  const model = config.model;
  const provider = new AnthropicMessagesProvider({ id: model, model, authMode: 'apiKey',
    token: () => token, promptCaching: false, totalTimeoutMs: 90000 });
  const result = await runAgent({ name: role, instructions, model }, facts, {
    providers: [withCallBudget(provider, { maxCalls: 1 })], maxModelCalls: 1,
    run: { sessionId: runId, journal: { store, runId, epochId: key } },
    spendBudget: { maxRunUsd: budget, reserveOutputTokens: 1200,
      priceTable: { 'claude-sonnet-4-6': { inputPerMillionUsd: 3, outputPerMillionUsd: 15 } } },
  });
  return { text: typeof result.content === 'string' ? result.content : '', cost: result.usage?.costUsd ?? budget };
}

export function agents(ledger: Ledger, invoke = generate, balance = remainingBudget): Agents {
  let exhausted = false;
  function remaining() {
    try { return balance(); } catch { return 0; }
  }
  const stopped = () => exhausted || remaining() <= 0;

  async function ask(job: Job, role: Role, key: string, instructions: string, facts: string) {
    if (stopped()) return '';
    const name = `model:${role}:${key}`;
    const session = await openCrew(ledger.root);
    try {
      const { id: runId } = await session.record(job);
      const identity = { taskId: runId, epochId: name, stepId: role, stepKind: 'activity' as const,
        idempotencyKey: `${runId}:${name}` };
      const reply = await once(ledger, job, { role, name,
        reconcile: async () => {
          const saved = await session.store.get(identity.idempotencyKey);
          return typeof saved?.result === 'string' ? saved.result : '';
        },
        run: async () => {
          await session.store.save({ ...identity, status: 'started' });
          const request = { role, instructions, facts, budget: remaining(), runId, key: name, store: session.store };
          try {
            const { text, cost } = await invoke(request);
            log(role, job.id, name, 'model', config.model, cost);
            await session.store.save({ ...identity, status: 'succeeded', result: text });
            return text;
          } catch (error) {
            exhausted = error instanceof OmegaSpendBudgetExceededError;
            const reason = exhausted ? 'Nightly budget exhausted' : 'Model unavailable';
            await session.store.save({ ...identity, status: 'failed', error: reason });
            log(role, job.id, name, 'failed', reason);
            return '';
          }
        },
      });
      return reply;
    } finally { session.close(); }
  }
  return { ask, stopped };
}
