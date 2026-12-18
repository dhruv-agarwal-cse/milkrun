import { afterEach, expect, test, vi } from 'vitest';
import { cloudSonar } from '../src/tools/sonar.ts';
import { command } from '../src/tools/command.ts';
import { crew } from './crew.ts';

afterEach(() => { vi.unstubAllGlobals(); });

test('API evidence is scoped to the branch, matching revision, analysis and new issues', async () => {
  const { repo } = crew();
  const revision = command(repo, 'git', ['rev-parse', 'HEAD']).output.trim();
  const request = vi.fn()
    .mockResolvedValueOnce(Response.json({ analyses: [{ key: 'scan', revision }] }))
    .mockResolvedValueOnce(Response.json({ projectStatus: { status: 'OK' } }))
    .mockResolvedValueOnce(Response.json({ total: 1, issues: [{ rule: 'S123', message: 'fix this' }] }));
  vi.stubGlobal('fetch', request);
  const result = await cloudSonar('project', 'fake').check({ dir: repo, branch: 'milkrun/fixture', round: 0 });
  expect(result).toMatchObject({ status: 'passed', issues: ['S123: fix this'] });
  expect(request.mock.calls[0][0]).toContain('branch=milkrun%2Ffixture');
  expect(request.mock.calls[1][0]).toContain('analysisId=scan');
  expect(request.mock.calls[2][0]).toContain('sinceLeakPeriod=true');
});

test('stale cloud analysis cannot pass', async () => {
  const { repo } = crew();
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ analyses: [{ key: 'old', revision: 'stale' }] })));
  const result = await cloudSonar('project', 'fake').check({ dir: repo, branch: 'milkrun/fixture', round: 0 });
  expect(result.status).toBe('unchecked');
});
