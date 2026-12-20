import type { Pull } from './fork.ts';

export interface Gate {
  status: 'passed' | 'failed' | 'unchecked';
  issues: string[];
  detail: string;
  pending?: boolean;
}
export interface Scan { dir: string; branch: string; round: number; pull?: Pull; deadline?: number; singlePoll?: boolean }
export interface Sonar { check(scan: Scan): Promise<Gate> }

export const unchecked = (reason: string): Gate => ({
  status: 'unchecked', issues: [], detail: `quality gate not checked: ${reason}`,
});
export function fakeSonar(reason = 'missing SONAR_TOKEN'): Sonar {
  return { check: async () => unchecked(reason) };
}

export const scanTimeout = 20 * 60_000;

export function cloudSonar(project: string, token: string): Sonar {
  async function api(path: string, parameters: Record<string, string>, deadline: number) {
    const timeout = Math.min(15000, deadline - Date.now());
    if (timeout <= 0) return;
    const response = await fetch(`https://sonarcloud.io/api/${path}?${new URLSearchParams(parameters)}`, {
      headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(timeout), redirect: 'error',
    });
    if (response.status === 404 || response.status === 429 || response.status >= 500) return;
    if (!response.ok) throw new Error(`Sonar ${path} HTTP ${response.status}`);
    return response.json();
  }

  async function issues(pullRequest: string, deadline: number) {
    const found: string[] = [];
    for (let page = 1; page <= 100; page++) {
      const result = await api('issues/search', { componentKeys: project, pullRequest,
        resolved: 'false', ps: '100', p: String(page) }, deadline);
      if (!result || !Array.isArray(result.issues) || !Number.isInteger(result.total)) return;
      for (const item of result.issues) found.push(`${item.rule} ${item.component ?? ''}:${item.line ?? ''} ${item.message}`);
      if (found.length === result.total) return found;
      if (!result.issues.length) return;
    }
  }

  async function check({ branch, pull, singlePoll, deadline = Date.now() + scanTimeout }: Scan): Promise<Gate> {
    if (!pull || !token || !project) return unchecked('missing PR, token or project');
    const pullRequest = String(pull.number);
    while (Date.now() < deadline) {
      const list = await api('project_pull_requests/list', { project }, deadline);
      const current = list?.pullRequests?.find((row: { key: string }) => row.key === pullRequest);
      if (current?.branch === branch && current.commit?.sha === pull.revision && (!current.url || current.url === pull.url)) {
        const gate = await api('qualitygates/project_status', { projectKey: project, pullRequest }, deadline);
        const status = gate?.projectStatus?.status;
        if (status === 'OK' || status === 'ERROR') {
          const found = await issues(pullRequest, deadline);
          if (found) return { status: status === 'OK' ? 'passed' : 'failed', issues: found,
            detail: `Sonar ${status}, PR #${pullRequest} at ${pull.revision}` };
        }
      }
      if (singlePoll) break;
      const delay = Math.max(0, Math.min(15000, deadline - Date.now()));
      await new Promise(resolve => setTimeout(resolve, delay));
    }
    return { ...unchecked('PR analysis still pending (up to 20 minutes per initial check)'), pending: true };
  }
  return { check };
}
