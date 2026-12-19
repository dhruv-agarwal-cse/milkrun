import { expect, test } from 'vitest';
import { homedir } from 'node:os';
import config from '../milkrun.config.ts';
import { fixture, targets } from '../src/tools/targets.ts';
import { remainingBudget } from '../src/ledger/log.ts';

test('only configured action forks run by default, even after a fixture rehearsal', () => {
  const names = ['checkout', 'cache', 'setup-node'];
  expect(targets()).toEqual(names.map(name => `~/Developer/milkrun-targets/${name}`));
  for (const [index, name] of names.entries()) {
    const path = targets()[index];
    expect(config.targets[index]).toEqual({ path, upstream: `actions/${name}`, fork: `dhruv-agarwal-cse/${name}`,
      sonarProject: `dhruv-agarwal-cse_${name}` });
    expect(targets(path)).toEqual([path]);
    expect(targets(`${homedir()}/Developer/milkrun-targets/${name}`)).toEqual([path]);
  }
  expect(targets(fixture)).toEqual([fixture]);
  expect(() => targets('other')).toThrow('not configured');
});

test('nightly work is bounded', () => {
  expect(config.maxTirionCalls).toBeLessThanOrEqual(2);
  expect(config.nightlyUsd).toBeGreaterThan(0);
  const charge = { role: 'Clerk', job: 1, step: 'test', event: 'call', ts: '', detail: '', cost_usd: config.nightlyUsd / 2 };
  expect(remainingBudget([charge])).toBe(config.nightlyUsd / 2);
  expect(() => remainingBudget([charge, charge])).toThrow('budget exhausted');
});
