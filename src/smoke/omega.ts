import { AnthropicMessagesProvider, runAgent } from '@future-agi/omega-core';
import { withCallBudget } from '@future-agi/omega-core/testing';
import config from '../../milkrun.config.ts';
import { log, remainingBudget } from '../ledger/log.ts';

if (!process.env.ANTHROPIC_API_KEY) process.loadEnvFile();
const key = process.env.ANTHROPIC_API_KEY;
if (!key) throw new Error('Missing Anthropic credentials');
const model = config.model;
const provider = new AnthropicMessagesProvider({ id: model, model, authMode: 'apiKey',
  token: () => key, promptCaching: false, totalTimeoutMs: 30000 });
const result = await runAgent({ name: 'Clerk', instructions: 'Answer in one word.', model },
  'Reply READY.', { providers: [withCallBudget(provider, { maxCalls: 1 })],
    maxModelCalls: 1,
    spendBudget: { maxRunUsd: remainingBudget(), reserveOutputTokens: 32,
      priceTable: { 'claude-sonnet-4-6': { inputPerMillionUsd: 3, outputPerMillionUsd: 15 } } } });
if (!result.content) throw new Error('Empty response');
log('Clerk', 0, 'smoke', 'done', model, result.usage?.costUsd);
console.log('Omega responded');
