import { expect, test, vi } from 'vitest';
import { scout } from '../src/roles/scout.ts';
import { crew } from './crew.ts';

vi.mock('../src/ledger/log.ts', () => ({ log: vi.fn() }));

test('npm exit 1 with updates queues unique runtime jobs in descending risk order', () => {
  const { ledger, repo } = crew();
  const scan = () => ({ ok: false, code: 1, output: JSON.stringify({
    picocolors: { current: '1.1.0', latest: '1.1.1' },
    nanoid: { current: '5.1.16', latest: '5.2.0' },
    'date-fns': { current: '2.30.0', latest: '4.4.0' },
    typescript: { current: '5.9.3', latest: '7.1.2' },
  }) });
  scout(ledger, repo, scan);
  expect(scout(ledger, repo, scan).map(job => job.risk)).toEqual([3, 2, 1]);
});

test('npm errors cannot pass as empty scans', () => {
  const { ledger, repo } = crew();
  expect(() => scout(ledger, repo, () => ({ ok: false, code: 1, output: '{"error":{}}' }))).toThrow('registry');
});
