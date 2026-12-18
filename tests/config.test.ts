import { expect, test } from 'vitest';
import config from '../milkrun.config.ts';
import { remainingBudget } from '../src/ledger/log.ts';

test('nightly work is bounded', () => {
  expect(config.maxTirionCalls).toBeLessThanOrEqual(2);
  expect(config.nightlyUsd).toBeGreaterThan(0);
  const charge = { role: 'Clerk', job: 1, step: 'test', event: 'call', ts: '', detail: '', cost_usd: config.nightlyUsd / 2 };
  expect(remainingBudget([charge])).toBe(config.nightlyUsd / 2);
  expect(() => remainingBudget([charge, charge])).toThrow('budget exhausted');
});
