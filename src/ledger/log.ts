import { appendFileSync, mkdirSync } from 'node:fs';

export function log(role: string, job: number, step: string, event: string, detail: string, cost_usd = 0) {
  const ts = new Date().toISOString();
  const prefix = `runs/run-${ts.slice(0, 10)}`;
  mkdirSync('runs', { recursive: true });
  const entry = { ts, role, job, step, event, detail, cost_usd };
  appendFileSync(`${prefix}.jsonl`, JSON.stringify(entry) + '\n');
  appendFileSync(`${prefix}.md`, `- ${ts} ${role} job ${job} ${step} ${event}: ${detail} ($${cost_usd})\n`);
}
