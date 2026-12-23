import { expect, test } from 'vitest';
import { decide, parseProse } from '../src/roles/clerk.ts';
import type { Inspection } from '../src/roles/inspector.ts';
import { render } from '../src/report/write.ts';
import { crew } from './crew.ts';

const evidence: Inspection = { fit: { ok: true, reason: 'passed' }, passes: 3, rounds: 0,
  gate: { status: 'passed', detail: 'quality gate passed', issues: [] } };

test('a major needs migration evidence, a blocked peer needs a retry condition', () => {
  const { ledger, repo } = crew();
  ledger.enqueue({ repo, dep: 'date-fns', from: '2.30.0', to: '4.4.0', risk: 3 });
  const [job] = ledger.jobs(repo);
  expect(decide(job, evidence).verdict).toBe('HOLD');
  const unaffected = { affectsUs: false, callSites: [], notes: 'unaffected', breakingChanges: [] };
  expect(decide(job, evidence, unaffected).verdict).toBe('SHIP');
  expect(decide(job, { ...evidence, passes: 2 }, unaffected).verdict).toBe('HOLD');
  expect(parseProse('{"review":"SHIP it!","cost":"Quiet night."}')).toEqual({ cost: 'Quiet night.' });
  const fit = { ...evidence.fit, migrated: true };
  expect(decide(job, { ...evidence, fit }).verdict).toBe('SHIP');
  expect(decide(job, { ...evidence, fit: { ok: false, peer: true, reason: 'conflict' } })).toMatchObject({
    verdict: 'SKIP', reason: expect.stringContaining('Retry'),
  });
});

test('Clerk accepts fenced JSON without allowing verdicts or malformed prose through', () => {
  const raw = '{"review":"SHIP it!","cost":"Quiet night."}';
  for (const fence of ['```json', '```JSON', '```']) {
    expect(parseProse([fence, raw, '```'].join('\n'))).toEqual({ cost: 'Quiet night.' });
  }
  expect(parseProse('```json\nnot JSON\n```')).toEqual({});
  expect(parseProse('```json\n' + raw)).toEqual({});
  expect(parseProse('```js\n' + raw + '\n```')).toEqual({});
});

test('report lists mergeable updates before failures and escapes untrusted output', () => {
  const { ledger, repo } = crew();
  for (const dep of ['bad', 'good']) {
    ledger.enqueue({ repo, dep, from: '1.0.0', to: '1.0.1', risk: 1, source: dep === 'good' ? 'pull/123' : 'pull/124' });
  }
  for (const job of ledger.jobs(repo)) {
    const gate = job.dep === 'bad' ? { ...evidence.gate, status: 'failed' as const, detail: '<script>' } : evidence.gate;
    const result = { ...evidence, gate };
    ledger.finish(ledger.start(job.id, 'inspect'), result, 'inspected');
    ledger.finish(ledger.start(job.id, 'report'), decide(job, result), 'reported');
  }
  const md = render(ledger, ledger.jobs(repo), '2000-01-01');
  expect(md.indexOf('SHIP — good')).toBeLessThan(md.indexOf('HOLD — bad'));
  expect(md).toContain('upstream PR #123');
  expect(md.match(/verified safe to merge/g)).toHaveLength(1);
  expect(md).not.toContain('<script>');
});
