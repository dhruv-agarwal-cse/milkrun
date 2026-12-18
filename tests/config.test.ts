import { expect, test } from 'vitest';
import config from '../milkrun.config.ts';

test('nightly work is bounded', () => {
  expect(config.maxTirionCalls).toBeLessThanOrEqual(2);
  expect(config.nightlyUsd).toBeGreaterThan(0);
});
