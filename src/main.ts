import { agents } from './agents.ts';
import { parseArgs } from 'node:util';
import config from '../milkrun.config.ts';
import { Ledger } from './ledger/store.ts';
import { runShift } from './roles/shift.ts';
import { headless } from './tools/tirion.ts';
import { cloudSonar, fakeSonar } from './tools/sonar.ts';
import { githubFork } from './tools/fork.ts';
import { source } from './tools/targets.ts';

if (!process.env.ANTHROPIC_API_KEY || !process.env.SONAR_TOKEN) {
  try { process.loadEnvFile(); } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}
const { values } = parseArgs({ options: { repo: { type: 'string' }, hours: { type: 'string' } } });
const ledger = new Ledger();
const ai = agents(ledger);
try {
  await runShift(ledger, values, { ai, connect(target) {
    const repo = source(target);
    const settings = config.targets.find(item => item.path === target);
    const fork = settings ? githubFork(settings, repo) : undefined;
    const token = process.env.SONAR_TOKEN;
    const sonar = token && settings ? cloudSonar(settings.sonarProject, token) : fakeSonar(settings ? undefined : 'fixture has no fork');
    return { repo, upstream: settings?.upstream, sonar, tools: { fork, repair: headless(), stopped: ai.stopped } };
  } });
} finally {
  ledger.db.close();
}
