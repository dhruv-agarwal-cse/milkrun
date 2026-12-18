import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { entries } from '../ledger/log.ts';
import type { Job, Ledger } from '../ledger/store.ts';
import type { Verdict } from '../roles/clerk.ts';
import type { Inspection } from '../roles/inspector.ts';

function accounting(date: string) {
  const roles = new Map<string, { seconds: number; usd: number }>();
  const starts = new Map<string, number>();
  for (const row of entries(date)) {
    const stats = roles.get(row.role) ?? { seconds: 0, usd: 0 };
    stats.usd += row.cost_usd;
    const time = Date.parse(row.ts);
    const key = `${row.role}:${row.job}:${row.step}`;
    if (row.event === 'started') starts.set(key, time);
    if (row.event === 'done' && ['read', 'fit', 'inspect', 'report'].includes(row.step)) {
      stats.seconds += (time - (starts.get(key) ?? time)) / 1000;
      starts.delete(key);
    }
    roles.set(row.role, stats);
  }
  return [...roles].map(([role, value]) => `${role}: ${value.seconds.toFixed(2)}s, $${value.usd.toFixed(6)}`);
}

function clean(value: string) {
  return value.replaceAll(/\s+/g, ' ').replaceAll(process.cwd(), '.').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

export function render(ledger: Ledger, jobs: Job[], date: string) {
  const merge: string[] = [], review: string[] = [], failures: string[] = [];
  for (const job of jobs) {
    const verdict = ledger.result<Verdict>(job.id, 'report');
    const inspection = ledger.result<Inspection>(job.id, 'inspect');
    const name = `${job.dep} ${job.from} → ${job.to} (${clean(job.repo.split('/').at(-1) ?? '')})`;
    if (!verdict || !inspection) {
      failures.push(`Job ${job.id}: ${name} incomplete`);
      continue;
    }
    const { gate, passes, fit } = inspection;
    const count = fit.ok ? `${passes}/3 tests` : 'fit unsuccessful';
    const line = `${verdict.verdict} — ${name}: ${clean(verdict.reason)} (${count}; job ${job.id})`;
    if (verdict.verdict === 'SHIP') merge.push(line);
    else review.push(line);
    if (!fit.ok || passes < 3 || gate.status !== 'passed' || gate.issues.length) {
      failures.push(`${job.dep}: ${clean(fit.reason)}; ${clean(gate.detail)}`);
    }
  }
  const section = (title: string, rows: string[]) => `## ${title}\n\n${rows.length ? rows.map(row => `- ${row}`).join('\n') : 'None.'}`;
  return [`# Milkrun Morning Report — ${date}`, section('Ready to merge', merge), section('Needs review', review),
    section('What went wrong', failures), section('Time and cost by role', accounting(date)),
    section('Tonight’s plan', [review.length ? 'Resolve the listed blockers before retrying held upgrades.' : 'Check for new releases.'])].join('\n\n') + '\n';
}

export function writeReport(ledger: Ledger, jobs: Job[]) {
  const date = new Date().toISOString().slice(0, 10);
  const md = render(ledger, jobs, date);
  const body = md.trim().split('\n\n').map(block => {
    const text = block.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    if (text.startsWith('# ')) return `<h1>${text.slice(2)}</h1>`;
    if (text.startsWith('## ')) return `<h2>${text.slice(3)}</h2>`;
    if (text.startsWith('- ')) return `<ul>${text.split('\n').map(line => `<li>${line.slice(2)}</li>`).join('')}</ul>`;
    return `<p>${text}</p>`;
  }).join('\n');
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Milkrun ${date}</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>body{max-width:75ch;margin:3rem auto;padding:0 1rem;font:1rem/1.6 system-ui;overflow-wrap:anywhere}</style>
<main>${body}</main></html>\n`;
  mkdirSync('reports', { recursive: true });
  for (const [ext, content] of Object.entries({ md, html })) {
    const file = `reports/${date}.${ext}`;
    writeFileSync(`${file}.tmp`, content);
    renameSync(`${file}.tmp`, file);
  }
  console.log(md);
}
