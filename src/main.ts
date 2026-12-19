import { agents } from './agents.ts';
import { parseArgs } from 'node:util';
import config from '../milkrun.config.ts';
import { Ledger, type Job } from './ledger/store.ts';
import { log } from './ledger/log.ts';
import { writeReport } from './report/write.ts';
import { runCrew } from './roles/crew.ts';
import { scout } from './roles/scout.ts';
import { headless } from './tools/tirion.ts';
import { cloudSonar, fakeSonar } from './tools/sonar.ts';
import { githubFork } from './tools/fork.ts';
import { source, targets } from './tools/targets.ts';

if (!process.env.ANTHROPIC_API_KEY || !process.env.SONAR_TOKEN) {
  try { process.loadEnvFile(); } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}
const { values } = parseArgs({ options: { repo: { type: 'string' } } });
const selected = targets(values.repo);
if (!selected.length) console.log('No targets. Try npm start -- --repo fixtures/sample-app');
const ledger = new Ledger();
const jobs: Job[] = [];
const ai = agents(ledger);
try {
  for (const target of selected) {
    const repo = source(target);
    const existing = ledger.jobs(repo);
    const settings = config.targets.find(item => item.path === target);
    if (!existing.length || existing.every(job => job.state === 'reported')) scout(ledger, repo, undefined, settings?.upstream);
    const fork = settings ? githubFork(settings, repo) : undefined;
    const token = process.env.SONAR_TOKEN;
    const sonar = token && settings ? cloudSonar(settings.sonarProject, token) : fakeSonar(settings ? undefined : 'fixture has no fork');
    await runCrew(ledger, repo, sonar, { fork, repair: headless(), stopped: ai.stopped }, ai);
    jobs.push(...ledger.jobs(repo));
    if (ai.stopped()) break;
  }
  if (selected.length) {
    await writeReport(ledger, jobs, ai);
    log('Clerk', 0, 'publish', 'done', `${jobs.length} verdicts`);
  }
} finally {
  ledger.db.close();
}
