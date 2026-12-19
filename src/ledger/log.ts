import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import config from '../../milkrun.config.ts';

interface Entry {
  ts: string; role: string; job: number; step: string; event: string; detail: string; cost_usd: number;
}

export function entries(date: string, directory = 'runs'): Entry[] {
  const file = `${directory}/run-${date}.jsonl`;
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line));
}

export function remainingBudget(spend = entries(new Date().toISOString().slice(0, 10))) {
  const remaining = config.nightlyUsd - spend.reduce((total, entry) => total + entry.cost_usd, 0);
  if (!Number.isFinite(remaining) || remaining <= 0) throw new Error('Nightly budget exhausted');
  return remaining;
}

export function log(role: string, job: number, step: string, event: string, detail: string, cost_usd = 0) {
  const ts = new Date().toISOString();
  const prefix = `runs/run-${ts.slice(0, 10)}`;
  mkdirSync('runs', { recursive: true });
  const entry = { ts, role, job, step, event, detail, cost_usd };
  appendFileSync(`${prefix}.jsonl`, JSON.stringify(entry) + '\n');
  appendFileSync(`${prefix}.md`, `- ${ts} ${role} job ${job} ${step} ${event}: ${detail} ($${cost_usd})\n`);
}
