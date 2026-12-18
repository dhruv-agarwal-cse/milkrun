import { existsSync, realpathSync, renameSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import config from '../../milkrun.config.ts';
import { command } from './command.ts';
import { copyFixture } from './fixture.ts';

const fixture = 'fixtures/sample-app';
const sample = resolve('.milkrun/sample-app');

export function targets(selected?: string) {
  if (!selected) return existsSync(sample) ? [...new Set([...config.repos, fixture])] : config.repos;
  if (selected !== fixture && !config.repos.includes(selected)) throw new Error('Repository not configured');
  return [selected];
}

export function source(target: string) {
  if (target === fixture && !existsSync(sample)) renameSync(copyFixture(), sample);
  const dir = realpathSync(target === fixture ? sample : target);
  if (!dir.startsWith(process.cwd() + sep)) throw new Error('Target must be inside this workspace');
  const root = command(dir, 'git', ['rev-parse', '--show-toplevel']);
  if (!root.ok || root.output.trim() !== dir) throw new Error('Expected an isolated git repository');
  if (target === fixture && !existsSync(`${dir}/node_modules/.package-lock.json`)) {
    const install = command(dir, 'npm', ['ci', '--ignore-scripts', '--no-audit']);
    if (!install.ok) throw new Error('Fixture installation failed');
  }
  return dir;
}
