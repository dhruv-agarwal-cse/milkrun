import { parseArgs } from 'node:util';
import config from '../milkrun.config.ts';
import { Ledger, type Job } from './ledger/store.ts';
import { log } from './ledger/log.ts';
import { writeReport } from './report/write.ts';
import { runCrew } from './roles/crew.ts';
import { scout } from './roles/scout.ts';
import { replay } from './tools/proposal.ts';
import { cloudSonar, fakeSonar } from './tools/sonar.ts';
import { source, targets } from './tools/targets.ts';

if (Object.keys(config.sonarProjects).length && !process.env.SONAR_TOKEN) {
  try { process.loadEnvFile(); } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}
const { values } = parseArgs({ options: { repo: { type: 'string' } } });
const selected = targets(values.repo);
if (!selected.length) console.log('No targets. Try npm start -- --repo fixtures/sample-app');
const ledger = new Ledger();
const jobs: Job[] = [];
try {
  for (const target of selected) {
    const repo = source(target);
    const existing = ledger.jobs(repo);
    if (!existing.length || existing.every(job => job.state === 'reported')) scout(ledger, repo);
    const project = config.sonarProjects[target];
    const token = process.env.SONAR_TOKEN;
    const sonar = token && project ? cloudSonar(project, token) : fakeSonar(token ? 'no configured Sonar project' : undefined);
    const repair = target === 'fixtures/sample-app' ? replay('runs/date-fns-proposal.json') : undefined;
    await runCrew(ledger, repo, sonar, { repair });
    jobs.push(...ledger.jobs(repo));
  }
  if (selected.length) {
    writeReport(ledger, jobs);
    log('Clerk', 0, 'publish', 'done', `${jobs.length} verdicts`);
  }
} finally {
  ledger.db.close();
}
