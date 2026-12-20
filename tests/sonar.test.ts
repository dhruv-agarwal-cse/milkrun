import { afterEach, expect, test, vi } from 'vitest';
import { cloudSonar, scanTimeout } from '../src/tools/sonar.ts';

const scan = { dir: 'fixture', branch: 'milkrun/demo', round: 0,
  pull: { number: 42, url: 'draft', fork: 'me/demo', revision: 'abc' } };
const list = (sha: string) => Response.json({ pullRequests: [{ key: '42', branch: scan.branch, commit: { sha } }] });

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

test('PR gate waits for matching revision, queries unresolved issues and handles multiple pages', async () => {
  vi.useFakeTimers();
  const request = vi.fn()
    .mockResolvedValueOnce(list('old'))
    .mockResolvedValueOnce(list('abc'))
    .mockResolvedValueOnce(Response.json({ projectStatus: { status: 'OK' } }))
    .mockResolvedValueOnce(Response.json({ total: 2, issues: [{ rule: 'S123', message: 'fix this' }] }))
    .mockResolvedValueOnce(Response.json({ total: 2, issues: [{ rule: 'S234', message: 'fix that' }] }));
  vi.stubGlobal('fetch', request);
  const result = cloudSonar('project', 'fake').check(scan);
  await vi.advanceTimersByTimeAsync(15000);
  expect((await result).issues).toEqual([expect.stringContaining('S123'), expect.stringContaining('S234')]);
  expect(request.mock.calls[2][0]).toContain('projectKey=project&pullRequest=42');
  expect(request.mock.calls[3][0]).toContain('componentKeys=project&pullRequest=42&resolved=false');
});

test('missing analysis times out in 20 minutes, never passes', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 404 })));
  const result = cloudSonar('project', 'fake').check(scan);
  await vi.advanceTimersByTimeAsync(scanTimeout);
  expect(await result).toMatchObject({ status: 'unchecked', detail: expect.stringContaining('20 minutes') });
});

test('an idle recheck polls just once and cannot use another revision', async () => {
  const request = vi.fn().mockResolvedValueOnce(list('old')).mockResolvedValueOnce(list('abc'))
    .mockResolvedValueOnce(Response.json({ projectStatus: { status: 'NONE' } }));
  vi.stubGlobal('fetch', request);
  const sonar = cloudSonar('project', 'fake');
  for (const calls of [1, 3]) {
    expect(await sonar.check({ ...scan, singlePoll: true })).toMatchObject({ status: 'unchecked', pending: true });
    expect(request).toHaveBeenCalledTimes(calls);
  }
});

test('missing pull request cannot pass', async () => {
  const result = await cloudSonar('project', 'fake').check({ ...scan, pull: undefined });
  expect(result.status).toBe('unchecked');
});
