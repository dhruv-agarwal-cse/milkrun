import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { command } from './command.ts';

export interface Gate {
  status: 'passed' | 'failed' | 'unchecked';
  issues: string[];
  detail: string;
}
export interface Scan { dir: string; branch: string; round: number }
export interface Sonar { check(scan: Scan): Promise<Gate> }

export const unchecked = (reason: string): Gate => ({
  status: 'unchecked', issues: [], detail: `quality gate not checked: ${reason}`,
});
export function fakeSonar(reason = 'missing SONAR_TOKEN'): Sonar {
  return { check: async () => unchecked(reason) };
}

// Only consume matching external analyses. Never upload code or follow a receipt URL.
export function cloudSonar(project: string, token: string): Sonar {
  async function api(path: string, parameters: Record<string, string>) {
    const response = await fetch(`https://sonarcloud.io/api/${path}?${new URLSearchParams(parameters)}`, {
      headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000), redirect: 'error',
    });
    if (!response.ok) throw new Error(`Sonar ${path} HTTP ${response.status}`);
    return response.json();
  }

  async function analysis(id: string): Promise<string> {
    for (let poll = 0; poll < 30; poll++) {
      const { task } = await api('ce/task', { id });
      if (task.componentKey !== project || task.id !== id) throw new Error('Scan identity mismatch');
      if (task.status === 'SUCCESS' && task.analysisId) return task.analysisId;
      if (!['PENDING', 'IN_PROGRESS'].includes(task.status)) throw new Error('Analysis failed');
      await wait(2000);
    }
    throw new Error('Analysis timeout');
  }

  async function check({ dir, branch, round }: Scan): Promise<Gate> {
    const report = resolve(dir, `.scannerwork-${round}`, 'report-task.txt');
    const id = existsSync(report) ? /^ceTaskId=(\S+)/m.exec(readFileSync(report, 'utf8'))?.[1] : undefined;
    const taskAnalysis = id ? await analysis(id) : undefined;
    const { analyses } = await api('project_analyses/search', { project, branch, ps: '1' });
    const latest = analyses?.[0];
    if (!latest?.key || !latest.revision || (taskAnalysis && latest.key !== taskAnalysis)) {
      return unchecked('no matching branch analysis');
    }
    const head = command(dir, 'git', ['rev-parse', 'HEAD']);
    const state = command(dir, 'git', ['status', '--porcelain', '--', 'src', 'package.json', 'package-lock.json', 'tsconfig.json']);
    if (!state.ok || state.output || !head.ok || head.output.trim() !== latest.revision) {
      return unchecked('scan does not match worktree revision');
    }
    const analysisId = latest.key;
    const { projectStatus } = await api('qualitygates/project_status', { analysisId });
    const search = await api('issues/search', { componentKeys: project, branch, resolved: 'false', sinceLeakPeriod: 'true' });
    if (!Array.isArray(search.issues) || search.total > 0 && !search.issues.length) return unchecked('incomplete issues');
    const issues = search.issues.map((issue: { rule: string; message: string }) => `${issue.rule}: ${issue.message}`);
    const status = projectStatus.status === 'OK' ? 'passed' : 'failed';
    return { status, issues, detail: `Sonar ${projectStatus.status}, analysis ${analysisId}` };
  }
  return { check };
}
